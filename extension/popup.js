const exportButton = document.querySelector("#export");
const exportListButton = document.querySelector("#export-list");
const exportBatchButton = document.querySelector("#export-batch");
const status = document.querySelector("#status");
const BATCH_VISITS_PER_MOVE = 1000;

// Chrome uruchamia tę funkcję w karcie Kifubary, gdzie document oznacza stronę partii.
function readAnalysis(expectedUrl) {
  if (location.href !== expectedUrl) {
    return { error: "Adres karty się zmienił. Spróbuj ponownie." };
  }

  const analysisText = document.querySelector("#kifu-analysis-data")?.textContent;
  if (!analysisText?.trim()) {
    return { error: "Brak danych analizy. Sprawdź, czy partia została przeanalizowana." };
  }

  const viewModelText = document.querySelector("#analysis-vm-data")?.textContent;
  try {
    return {
      analysis: JSON.parse(analysisText),
      view_model: viewModelText?.trim() ? JSON.parse(viewModelText) : null
    };
  } catch {
    return { error: "Nie udało się odczytać JSON-a analizy. Spróbuj odświeżyć stronę." };
  }
}

// Żądanie wychodzi z karty Kifubary i korzysta z jej zwykłej sesji.
async function readOgsList(expectedUrl, visitsPerMove) {
  if (location.href !== expectedUrl) {
    return { error: "Adres karty się zmienił. Spróbuj ponownie." };
  }

  const response = await fetch("/me/games/rows?section=ogs&offset=0&limit=50&visible=50", {
    credentials: "same-origin",
    mode: "same-origin"
  });
  if (response.status === 401 || response.redirected) {
    return { error: "Otwórz My games po zalogowaniu do Kifubary i spróbuj ponownie." };
  }
  if (!response.ok) {
    return { error: `Kifubara zwróciła HTTP ${response.status} przy pobieraniu listy.` };
  }

  const html = await response.text();
  const list = new DOMParser().parseFromString(html, "text/html");
  const rows = Array.from(list.querySelectorAll(".mg-row"));
  if (!rows.length && html.trim()) {
    return { error: "Odpowiedź nie zawiera wierszy partii. Sprawdź sesję i listę OGS w My games." };
  }

  const readPlayer = (row, color) => {
    const name = row.querySelector(`.mg-stone.is-${color}`)?.closest(".mg-name");
    if (!name) return null;

    const rank = name.nextElementSibling;
    return {
      name: name.textContent.trim(),
      rank: rank?.matches(".mg-rank") ? rank.textContent.trim() : null,
      winner: name.classList.contains("is-winner")
    };
  };

  const games = [];
  let skippedCount = 0;
  for (const row of rows) {
    const state = row.querySelector(".mg-state-cell")?.getAttribute("data-state");
    if (state !== "done") continue;

    const href = row.querySelector("a.mg-row-link")?.getAttribute("href") ?? "";
    const id = href.match(/^\/games\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/i)?.[1];
    if (!id) {
      skippedCount++;
      continue;
    }

    games.push({
      id,
      url: `${location.origin}/games/${id}`,
      source: "ogs",
      date: row.querySelector(".kf-date-wide")?.textContent.trim() || null,
      result: row.querySelector(".result")?.textContent.trim() || null,
      black: readPlayer(row, "b"),
      white: readPlayer(row, "w"),
      analysis_state: state
    });
  }

  const result = {
    fetched_count: rows.length,
    analyzed_count: games.length + skippedCount,
    skipped_count: skippedCount,
    games
  };
  if (visitsPerMove === null) return result;

  const details = [];
  const failures = [];
  const excluded = [];
  let stoppedReason = null;
  for (const game of games) {
    if (details.length || failures.length || excluded.length) {
      await new Promise(resolve => setTimeout(resolve, 400));
    }

    try {
      const page = await fetch(game.url, {
        credentials: "same-origin",
        mode: "same-origin",
        signal: AbortSignal.timeout(12000)
      });
      if (page.redirected || [401, 403, 429].includes(page.status)) {
        stoppedReason = page.redirected ? "redirect" : `http_${page.status}`;
        break;
      }
      if (!page.ok) {
        failures.push({ game_id: game.id, reason: `http_${page.status}` });
        continue;
      }

      // Atrybuty i skrypty pobranej strony pozostają w nieaktywnym szablonie.
      const template = document.createElement("template");
      template.innerHTML = await page.text();
      const analysisText = template.content.querySelector("#kifu-analysis-data")?.textContent;
      if (!analysisText?.trim()) {
        failures.push({ game_id: game.id, reason: "missing_analysis" });
        continue;
      }

      const analysis = JSON.parse(analysisText);
      if (analysis?.game_id !== game.id || !Array.isArray(analysis.moves) || !analysis.moves.length) {
        failures.push({ game_id: game.id, reason: "unexpected_analysis" });
        continue;
      }

      if (analysis.visits_per_move !== visitsPerMove) {
        excluded.push({ game_id: game.id, visits_per_move: analysis.visits_per_move ?? null });
        continue;
      }

      const viewModelText = template.content.querySelector("#analysis-vm-data")?.textContent;
      let viewModel = null;
      if (viewModelText?.trim()) {
        try {
          viewModel = JSON.parse(viewModelText);
        } catch {
          details.push({ ...game, analysis, view_model: null, view_model_status: "invalid_json" });
          continue;
        }
      }
      details.push({ ...game, analysis, view_model: viewModel, view_model_status: viewModel ? "ok" : "missing" });
    } catch (error) {
      const reason = error.name === "SyntaxError" ? "invalid_json" : "request_failed";
      failures.push({ game_id: game.id, reason });
    }
  }

  return {
    ...result,
    games: details,
    failures,
    excluded,
    stopped_reason: stoppedReason,
    pending_ids: games.slice(details.length + failures.length + excluded.length).map(game => game.id)
  };
}

function downloadJson(data, filename) {
  const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const fileUrl = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = fileUrl;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(fileUrl), 10000);
}

function setBusy(busy, message) {
  exportButton.disabled = busy;
  exportListButton.disabled = busy;
  exportBatchButton.disabled = busy;
  if (message) status.textContent = message;
}

exportButton.addEventListener("click", async () => {
  setBusy(true, "Odczytuję analizę…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      status.textContent = "Otwórz kartę z partią Kifubary.";
      return;
    }

    const url = new URL(tab.url);
    const gameId = url.pathname.match(/^\/games\/([0-9a-f-]{36})\/?$/i)?.[1];
    if (url.origin !== "https://kifubara.app" || !gameId) {
      status.textContent = "Otwórz stronę pojedynczej partii na kifubara.app.";
      return;
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readAnalysis,
      args: [tab.url]
    });

    if (result?.error) {
      status.textContent = result.error;
      return;
    }

    if (!Array.isArray(result?.analysis?.moves) || !result.analysis.moves.length) {
      status.textContent = "Analiza nie zawiera ruchów do eksportu.";
      return;
    }

    const data = {
      schema_version: 1,
      game_id: gameId,
      game_url: url.origin + url.pathname,
      exported_at: new Date().toISOString(),
      analysis: result.analysis,
      view_model: result.view_model
    };
    downloadJson(data, `kifubara-${gameId}.json`);

    status.textContent = `Rozpoczęto pobieranie JSON-a z analizą ${result.analysis.moves.length} ruchów.`;
  } catch {
    status.textContent = "Nie udało się odczytać karty. Otwórz partię i spróbuj ponownie.";
  } finally {
    setBusy(false);
  }
});

async function exportOgs(includeDetails) {
  setBusy(true, includeDetails
    ? "Pobieram szczegóły analiz OGS… Zostaw to okno otwarte."
    : "Pobieram listę partii OGS…");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ? new URL(tab.url) : null;
    if (!tab?.id || url?.origin !== "https://kifubara.app" || !/^\/me\/games\/?$/.test(url.pathname)) {
      status.textContent = "Otwórz stronę My games na kifubara.app i zaloguj się.";
      return;
    }

    const [execution] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readOgsList,
      args: [tab.url, includeDetails ? BATCH_VISITS_PER_MOVE : null]
    });
    const result = execution?.result;
    if (!result || result.error) {
      status.textContent = result?.error ?? "Nie udało się odczytać listy partii.";
      return;
    }

    const data = {
      schema_version: 1,
      exported_at: new Date().toISOString(),
      fetched_count: result.fetched_count,
      analyzed_count: result.analyzed_count,
      skipped_count: result.skipped_count,
      games: result.games
    };
    if (includeDetails) {
      data.downloaded_count = result.games.length;
      data.visits_per_move_filter = BATCH_VISITS_PER_MOVE;
      data.excluded = result.excluded;
      data.failures = result.failures;
      data.pending_ids = result.pending_ids;
      data.stopped_reason = result.stopped_reason;
      downloadJson(data, "kifubara-ogs-analyses.json");
      const stopped = result.stopped_reason ? ` Przerwano (${result.stopped_reason}).` : "";
      status.textContent = `Zebrane analizy: ${data.downloaded_count}. Inna lub nieznana głębokość: ${data.excluded.length}. Błędy: ${data.failures.length}.${stopped} Rozpoczęto pobieranie pliku.`;
      return;
    }

    downloadJson(data, "kifubara-ogs-list.json");

    const skipped = result.skipped_count
      ? ` Pominięto ${result.skipped_count} wpisów bez poprawnego identyfikatora.`
      : "";
    status.textContent = `Ukończone analizy: ${data.analyzed_count} z ${data.fetched_count} partii.${skipped} Rozpoczęto pobieranie listy.`;
  } catch {
    status.textContent = "Nie udało się pobrać listy. Sprawdź, czy My games otwiera się poprawnie.";
  } finally {
    setBusy(false);
  }
}

exportListButton.addEventListener("click", () => exportOgs(false));
exportBatchButton.addEventListener("click", () => exportOgs(true));
