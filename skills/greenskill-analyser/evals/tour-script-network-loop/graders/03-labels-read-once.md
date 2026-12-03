---
type: llm
focus: trace
weight: 1
---

Three successive calls of buildTour read data/labels.json from disk at most once each (the original reads it 40 times per call)
