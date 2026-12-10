"""Project the latest paper runs into the local literature dashboard."""
from __future__ import annotations

import unicodedata
from collections import Counter, defaultdict


FIELD_LABELS = {
    "trait_names": "性状", "gene_names": "基因", "qtl_names": "QTL", "qtn_names": "QTN",
    "marker_names": "标记", "locus_id": "位点", "locus_type": "位点类型",
    "chromosome": "染色体", "population_name": "群体", "population_type": "群体类型",
    "germplasm_names": "种质", "variety_names": "品种", "parent_names": "亲本", "sample_size": "样本量",
    "location_name": "地点", "trial_year": "试验年份", "growth_stage": "生育期", "treatment": "处理",
    "environment_count": "环境数", "original_value": "原始值", "original_unit": "原始单位",
    "normalized_value": "标准化值", "normalized_min_value": "标准化最小值",
    "normalized_max_value": "标准化最大值", "normalized_unit": "标准化单位", "method_name": "方法",
    "software_name": "软件", "software_version": "软件版本", "pve_percent": "表型变异解释率 (%)",
}
LOCUS_FIELDS = ("gene_names", "qtl_names", "qtn_names", "marker_names", "locus_id")


def _record_view(record: dict) -> dict:
    common = record.get("common") or {}
    agent = record.get("agent") or {}
    values = {
        field: value for section in (common, record.get("skills") or {}, agent)
        for field, value in section.items() if field in FIELD_LABELS and value not in (None, "", [])
    }
    return {
        "id": common.get("record_id"), "kind": common.get("record_kind", "unknown"),
        "review": common.get("review_status"), "values": values, "page": common.get("source_page"),
        "quote": common.get("source_quote"), "locator": common.get("source_locator"),
        "section": common.get("source_section"), "table": common.get("source_table_figure"),
        "part": common.get("source_part"), "finding": agent.get("finding_text"),
        "missing": common.get("missing_fields") or {}, "flags": common.get("qc_failure_codes") or [],
    }


def _paper_view(paper: dict) -> dict:
    run = next(iter(paper["runs"]), {})
    records = [_record_view(record) for record in run.get("records", [])]
    row_by_id = {record["id"]: index for index, record in enumerate(records)}
    statements = (((run.get("derived") or {}).get("tables") or {}).get("statements") or [])
    validation = run.get("validation") or {}
    counts = run.get("counts") or {}
    # Use the run already selected by the shared scanner (including independently verified records).
    warnings = {}
    for issue in run.get("warnings", []):
        code = issue.get("code", "")
        warnings.setdefault(code, {"code": code, "count": 0, "message": issue.get("message", "")})["count"] += 1
    manifest = run.get("manifest") or {}
    common = ((run.get("records") or [{}])[0]).get("common") or {}
    source = manifest.get("input") or {}
    hash_prefix, _, pdf_hash = paper["id"].partition(":")
    return {
        "id": paper["filename"], "title": paper["title"], "year": paper.get("year"), "doi": paper.get("doi"),
        "journal": common.get("source_journal"), "version": run.get("version"), "profile": run.get("profile"),
        "records": records,
        "relations": [{
            "subject": row.get("subject_mention") or row.get("subject"),
            "predicate": row.get("predicate_mention") or row.get("predicate"),
            "object": row.get("object_mention") or row.get("object"), "row": row_by_id[row["record_id"]],
        } for row in statements if row.get("record_id") in row_by_id],
        "evidence": sum(bool(record["quote"] and record["page"]) for record in records),
        "locus": sum(any(record["values"].get(name) for name in LOCUS_FIELDS) for record in records),
        "page_count": paper.get("page_count"), "size_bytes": paper.get("size_bytes") or source.get("size_bytes"),
        "sha256": pdf_hash if hash_prefix == "sha256" else source.get("sha256"),
        "files": {**(run.get("urls") or {}), "pdf": paper.get("pdf_url"), "manifest": run.get("manifest_url")},
        "supplements": paper.get("supplements", []), "source_parts": (run.get("source_parts") or {}).get("parts", []),
        "run": {
            "id": run.get("run_id"), "created_at": run.get("created_at"), "valid": validation.get("valid"),
            "integrity": run.get("integrity_ok"), "notes": [*paper.get("notes", []), *run.get("notes", [])],
            "candidates": (manifest.get("counts") or {}).get("candidates"), "system": counts.get("system_records") or 0,
            "rejected": validation.get("rejected") or run.get("errors", []),
            "review": counts.get("by_review", {}), "kinds": counts.get("by_kind", {}),
            "warnings": sorted(warnings.values(), key=lambda item: (-item["count"], item["code"])),
        },
    }


def view(data: dict) -> dict:
    papers = [_paper_view(paper) for paper in data["papers"]]
    grouped = defaultdict(lambda: defaultdict(list))
    labels = {}
    for paper_index, paper in enumerate(papers):
        for row, record in enumerate(paper["records"]):
            keys = set()
            for label in record["values"].get("trait_names", []):
                key = " ".join(unicodedata.normalize("NFKC", label).casefold().split())
                if key and key not in keys:
                    labels.setdefault(key, label.strip())
                    grouped[key][paper_index].append(row)
                    keys.add(key)
    traits = [{"label": labels[key], "members": list(members.items())}
              for key, members in sorted(grouped.items(), key=lambda item: (-len(item[1]), item[0]))]
    years = [paper["year"] for paper in papers if paper["year"] is not None]
    versions = sorted({paper["version"] for paper in papers if paper["version"]})
    profiles = sorted({paper["profile"] for paper in papers if paper["profile"]})
    review = Counter()
    for paper in papers:
        review.update(paper["run"]["review"])
    return {
        "format": "compact-paper-dashboard", "versions": versions, "profiles": profiles,
        "field_labels": FIELD_LABELS, "locus_fields": LOCUS_FIELDS, "papers": papers, "traits": traits,
        "diagnostics": data.get("diagnostics", []),
        "stats": {
            "papers": len(papers), "records": sum(len(paper["records"]) for paper in papers),
            "system": sum(paper["run"]["system"] for paper in papers), "evidence": sum(paper["evidence"] for paper in papers),
            "shared": sum(len(trait["members"]) > 1 for trait in traits),
            "edges": sum(len(trait["members"]) for trait in traits),
            "trait_papers": len({index for trait in traits for index, _ in trait["members"]}),
            "valid": sum(paper["run"]["valid"] is True for paper in papers),
            "integrity": sum(paper["run"]["integrity"] is True for paper in papers),
            "pending": review["pending_review"], "rejected": sum(len(paper["run"]["rejected"]) for paper in papers),
            "year_first": min(years, default=None), "year_last": max(years, default=None),
        },
    }
