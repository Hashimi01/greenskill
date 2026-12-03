## Model calls for one simulated museum day (600 questions, 12 exhibits)

| Scenario (unique / placeholder / common) | Before | After, strict key | After, normalized key | Saved (normalized) | Answers that differ (normalized key) |
|---|---|---|---|---|---|
| 100 % / 0 % / 0 % | 600 | 600 | 600 | **0 %** | 0 (only case/spacing variants) |
| 60 % / 15 % / 25 % | 600 | 453 | 415 | **31 %** | 68 (only case/spacing variants) |
| 40 % / 30 % / 30 % | 600 | 362 | 309 | **49 %** | 153 (only case/spacing variants) |
| 20 % / 40 % / 40 % | 600 | 223 | 163 | **73 %** | 228 (only case/spacing variants) |

## Burst: 20 identical questions in flight at once (mock latency 50 ms)

Model calls: 20 -> 1

## Failure path

Timeout -> not cached; next visitor triggers a new call (2 calls for fail, ok, ok): OK
Edited facts -> new key; case/space/«?» variants -> same key: OK

## Cost of the cache

Cache hit (hash + lookup, whole mocked route): 20.1 µs per question
Memory for the full cache (500 entries, 800-char answers): ~122 KB of heap

All assertions passed.
