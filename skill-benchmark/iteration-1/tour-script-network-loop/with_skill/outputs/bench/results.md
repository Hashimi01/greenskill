| Case | Metric | Before | After | Saved |
|---|---|---|---|---|
| 40 exhibits | requests | 80 | 2 | -98% |
| 40 exhibits | bytes | 83462 B | 82669 B | -1% |
| 40 exhibits | fileReads | 40 | 1 | -98% |
| 40 exhibits | ms | 3761 ms | 100 ms | -97% |
| shuffled + duplicates | requests | 14 | 2 | -86% |
| shuffled + duplicates | bytes | 14599 B | 10416 B | -29% |
| shuffled + duplicates | fileReads | 7 | 1 | -86% |
| shuffled + duplicates | ms | 673 ms | 95 ms | -86% |
| string ids | requests | 6 | 2 | -67% |
| string ids | bytes | 6259 B | 6267 B | -0% |
| string ids | fileReads | 3 | 1 | -67% |
| string ids | ms | 276 ms | 219 ms | -21% |
| empty | requests | 0 | 0 | - |
| empty | bytes | 0 B | 0 B | - |
| empty | fileReads | 0 | 0 | - |
| empty | ms | 0 ms | 0 ms | - |

Output identical (deepStrictEqual) on all 4 cases. Wall time = median of 5 runs.
