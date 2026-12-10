---
name: breedtrace
description: Extract and validate evidence-anchored JSONL from breeding / plant-genetics literature PDFs under the versioned data contract of this repository. Use for PDF-to-JSONL conversion, provenance-backed QTL/GWAS/phenotype/method extraction, and paper dashboard generation (生成论文看板).
---

# BreedTrace

This Skill is the operational entry point to the **breeding data contract**. The repository owns the contract
(field catalog → schema, profiles, vocabularies, rules, releases). This file only describes the workflow. It
deliberately lists **no fields and no versions**: both are resolved at runtime from `releases/`. Everything you
need for one paper is written into a generated brief.

Launcher: `scripts/breedtrace` in this skill directory. It works through a symlink, and uses the repository
`.venv` when present. Run `scripts/breedtrace --help` for all options.

## Workflow (agent mode — you are the extraction model)

1. **Resolve the contract.** Say which version and profile you will use:
   `scripts/breedtrace resolve --schema-version latest --profile pdf_extraction`
   Use `latest` unless the user names a version. For reproducing an earlier run, pass the exact version
   recorded in its `*.manifest.json`. Other profiles (see the output of `resolve`) are chosen with `--profile`.
2. **Prepare.**
   `scripts/breedtrace paper.pdf --profile pdf_extraction --schema-version latest --out-dir out/`
   The command exits with status 3 and creates `out/paper.work/`, containing `brief.md`, `pages.txt`,
   `candidate.schema.json` and `request.json`. The request pins the resolved version.
   For scanned PDFs, pass an OCR/MinerU text layer with `--text-layer paper.pages.jsonl`.
   When the paper comes in several files (supplementary materials, an appendix), give every further file with
   `--supplement FILE` in the same command; label an appendix (附录, author appendix) as
   `--supplement FILE:appendix` so its records carry `source_part: appendix`. They are parts of one source:
   `pages.txt` then marks the pages of each part, and evidence from a supplement names its part as the brief
   describes. Never run a supplement as a paper of its own, and never cite a part that was not given.
3. **Extract.** Read `brief.md` completely, then `pages.txt`, page by page. Write
   `out/paper.work/candidates.json` exactly as the brief and `candidate.schema.json` describe. Long papers can
   be done in page batches that are appended to the same `candidates` array.
   When the paper itself connects statements (a conclusion rests on a result, a result was produced by a
   method), give the target candidate a short `ref` and list it under the source candidate's `links`. The
   brief names the link types the profile allows. Keep the author's hedging words and stated limitations
   verbatim in the fields the brief lists under "Evidence chain".
   When a quote relates two entities, state the relation as subject, verbatim predicate and object in the
   fields the brief lists under "Relations". Do not leave it inside the finding text and do not choose a
   relation code: the pipeline anchors the mentions in the quote and derives the code.
   State the research workflow as the brief describes under "Research workflow": give a statement its role
   (background, question, objective, hypothesis, design, result, conclusion) when the wording shows it, make
   each experimental or analysis step its own method candidate, and link what the paper connects: the
   experiment to the hypothesis it was run to test, a statement to the question it answers, a step to the
   earlier step whose output it uses. Record a hypothesis only when the authors state one. Order of
   presentation is not a dependency.
   When the paper reports an experiment that validates a conclusion (complementation, transgenics, gene
   editing, expression, enzyme assay, interaction), link it from the conclusion with `links.validated_by`; the
   record then reads `experiment_reported` instead of `candidate`, and the association record keeps its own
   evidence. For a review, put the original-study lead the text prints into the field the brief lists for it —
   a review's paraphrase is marked `review_report` and must not look like its own experiment.
4. **Finalize.** Run the same command as in step 2 again (or `scripts/breedtrace finalize out/paper.work`).
   The pipeline then:
   - verifies every quote against the PDF text;
   - assembles records: identifiers, locators, schema version, normalized values and review fields are
     computed, never taken from you;
   - validates the records against the pinned contract;
   - turns `links` into record IDs; a link to a rejected candidate is dropped and flagged, never guessed;
   - compares what the main text cites (supplementary figures and tables, supplementary materials, an appendix)
     with the files it was given;
   - writes `paper.jsonl`, `paper.validation.json` (including the evidence-chain audit `argument_structure`,
     the workflow audit `workflow_structure` and the source completeness `source_parts`),
     `paper.errors.jsonl` and `paper.manifest.json`.
5. **Repair and re-run.** Read `paper.errors.jsonl` and the warnings in `paper.validation.json`. Fix
   `candidates.json` and finalize again; outputs are overwritten deterministically.
   - `EVIDENCE_QUOTE_NOT_FOUND`: copy the quote verbatim from the page, or drop the candidate if the paper does
     not say it.
   - `RECORD_INVALID`: follow the issue messages (wrong type, vocabulary code, missing paired field, …).
   - Value-presence warnings: a value is not literally on the evidence page. Correct it, or accept that the
     record stays `pending_review`.
   - `CANDIDATE_LINK_*` warnings: fix the `ref` / `links`, or remove a link the paper does not state.
   - Audit flags in `argument_structure` (for example `NO_WARRANT`, `QUALIFIER_NOT_CAPTURED`) are review hints.
     Add a link or a hedge only when the paper states it.
   - Flags in `workflow_structure` (for example `HYPOTHESIS_UNTESTED`, `RESULT_WITHOUT_METHOD`) are review
     hints too. Add the link if the paper states the connection; leave the gap if it does not.
   - `EVIDENCE_PART_UNKNOWN`: the candidate cites a part that was not given. Use the part labels of
     `pages.txt`.
   - `SOURCE_PART_UNAVAILABLE` and `source_parts.missing`: the text cites a part of the paper that was not
     supplied. Do not fill anything in for it. Tell the user which part is missing; when they provide it, run
     again with `--supplement` (or `--supplement FILE:appendix` for an appendix).
   - `SOURCE_PART_NOT_PARSED` and `source_parts.parts[]` state `supplied_no_text`: the file is there but has no
     text layer to search. Ask for an OCR/MinerU text layer (`--text-layer` for the main text; a supplement needs
     its own text, not a reconstruction of its content).
   - A warning marked `blocking: false` (`R018` asset URI, `R036`/`R037` relation evidence) is informational: it
     does not put the record in `pending_review`. Do not try to satisfy it by inventing a value.
   Never "fix" a record by inventing content.
6. **Report** to the user:
   - the resolved contract version and profile;
   - records accepted / rejected / pending review, with the count definitions: `records = candidates − rejected
     + system_records` (one asset manifest per input file), and `pending_review` is a subset of the accepted
     records, not a second bucket (`counts.count_definitions` repeats this);
   - the relation summary (`counts.relation`): statements, `coded` / `ambiguous` / `no_cue` / `negated`, and
     `coverage` — and, for the non-`coded` ones, whether the fix is a vocabulary gap or an entity mention to
     register;
   - the evidence-chain summary (statements, unresolved links, audit flags);
   - the workflow summary (stages, link types, flags such as an untested hypothesis);
   - whether the source is complete, which cited parts were not supplied, and the state of each supplied part;
   - the output paths;
   - any ambiguity you left unresolved.

## Invariants

- **Provenance is mandatory.** Every model-produced record has a physical page number and a minimal verbatim
  quote; table values also carry the table/figure label and row/column keys. Unverifiable quotes are rejected,
  not repaired.
- **Atomic records.** One statement, observation, method or result per record. One table row with three traits
  becomes three observations.
- **Never infer.** Missing information is omitted (no `null`, no empty strings, no guesses, no background
  knowledge). Association is never upgraded to causation. Fields that the contract marks as human judgement,
  later generation or future sources are not exposed to you and are never fabricated. A hypothesis, a
  dependency between steps or the content of a supplement that the files do not state is not extracted.
- **One paper, one source, possibly several files.** The main text and its supplements are extracted in one
  run. A missing part is reported, never reconstructed.
- **Raw and normalized stay separate.** You copy raw values and units as printed. Normalization is
  deterministic, uses the repository unit table, and is done by the pipeline.
- **Records are consumed downstream without a second parse.** Knowledge-graph edges, corpus annotations and QA
  items are built from fields, so a relation that is only prose in a finding does not exist for them. You
  write the three verbatim parts of a statement; offsets, entity types and relation codes are computed.
- **Contract-driven.** Use only the fields, record kinds and vocabulary codes listed in the brief for the
  resolved version. Never reuse an old brief or field list: after a new contract release, the next run follows
  it automatically.
- **Production data is released data.** Outputs always carry the explicit resolved version. `--schema-version dev`
  (the unreleased working tree) needs `--allow-unreleased` and is for contract development only.

## Other modes

- To show a processed batch in a local dashboard, run `python scripts/make_dashboard.py --root BATCH_DIR --out DASHBOARD.html`
  from the repository. The batch root contains the PDFs and their extraction output. Repeat `--scan SUBDIR`
  to select specific input and output folders within that root. “生成看板” and “生成新版看板” use the compact default,
  with the latest run per paper and a cross-paper trait graph. Pass `--full` only when the user explicitly selects
  “旧版” or “复杂版” as the dashboard to generate (English: “legacy dashboard” or “full dashboard”). A request for
  “旧版风格” selects the appearance of the compact dashboard, so use the default command.
- `--backend candidates --candidates file.json`: finalize candidates that were produced elsewhere.
- `--backend module:callable`: plug in your own extractor (for example an LLM API client). It receives
  `(doc, profile, rc, options)` and returns the candidates document. The same verification and validation apply.
- `--backend mock`: a deterministic rule-based smoke test with no model.
- `scripts/breedtrace validate out/paper.jsonl`: validates each record against the version it declares.
- `scripts/breedtrace bundle out/paper.jsonl [--legacy-v1]`: derives the per-paper `document_bundle` view.
- `bdc derive out/paper.jsonl --out derived/` and `bdc audit out/paper.jsonl` (repository CLI): relational tables,
  statements, triples, a property graph, the research workflow, an entity-annotated corpus and QA seeds, and
  the evidence-chain and workflow audits on any record set.
- `bdc verify tasks out/paper.jsonl --out review/`, then `bdc verify apply out/paper.jsonl VERDICTS --out review/
  --manifest out/paper.manifest.json` (repository CLI): semantic verification. The task file asks, per record
  and per link, whether the quote really states the value and whether the paper really connects the two
  records. It must be answered by a verifier that is **not** the model that extracted the paper: if you
  extracted it, do not verify it yourself. Verdicts change review fields only.
