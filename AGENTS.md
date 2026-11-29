# Delegowanie analiz go

- Gdy użytkownik prosi o analizę partii, konkretnego ruchu lub pozycji, porównanie wariantów joseki, rozwiązanie tsumego albo analizę wzorców w Mistakes Registry, deleguj zadanie do projektowego subagenta `go_coach` z `.codex/agents/go-coach.toml`. Ta instrukcja obejmuje też dalsze pytania wymagające nowego odczytu tej samej pozycji. Jeśli użytkownik poprosi o analizę bez delegowania, zastosuj się do jego prośby.
- Przekaż agentowi dostępne materiały, dotychczasowe ustalenia i ograniczenia użytkownika, w tym zasady korzystania z silnika lub planszy. Zaczekaj na wynik i przedstaw w głównej rozmowie wyjaśnienie oparte na sprawdzonych wariantach.
- Dla Kifubary z numerem ruchu zastosuj workflow projektowego skilla `kifubara-mistake-review`. Dopilnuj jednego wpisu w rejestrze. Jeśli subagent nie ma potrzebnego narzędzia lub dostępu do pliku, wykonaj brakujący krok w głównej rozmowie w ramach dostępnych uprawnień.
- Przy zmianach w kodzie i zwykłych pytaniach organizacyjnych prowadź pracę w głównej rozmowie. Jeśli delegowanie jest niedostępne, przeprowadź analizę w głównej rozmowie według instrukcji `go_coach` i poinformuj o tym użytkownika.
