"""Merge KAMIS public agri price CSVs into compact JSON for the mock trading app."""
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA_OUT = ROOT / "data" / "market_history.json"
DOWNLOADS = Path(r"c:\Users\Khkma\Downloads")

PRIORITY_NAMES = [
    "양파", "사과", "배", "감귤", "포도", "방울토마토", "배추", "무",
    "느타리버섯", "고구마", "대파", "돼지고기", "삼겹살", "계란", "고등어",
    "쇠고기", "닭고기", "감자", "쌀",
]

TICKER_MAP = {
    "양파": "ONION", "사과": "APPLE", "배": "PEAR", "감귤": "CITRUS",
    "포도": "GRAPE", "방울토마토": "TOMATO", "느타리버섯": "MUSH",
    "배추": "CABB", "무": "RADISH", "대파": "LEEK", "마늘": "GARL",
    "고구마": "SWPOT", "감자": "POTAT", "쌀": "RICE", "돼지고기": "PORK",
    "쇠고기": "BEEF", "닭고기": "CHICK", "고등어": "MACK", "삼겹살": "BELLY",
    "계란": "EGG", "참치": "TUNA", "오징어": "SQUID", "새우": "SHRMP",
}

GRADES = frozenset({"상품", "S과", "L과", "M과"})
NAME_SET = frozenset(PRIORITY_NAMES)


def discover_csv_files() -> list[Path]:
    files = sorted(DOWNLOADS.glob("*농수축산물*도소매*.csv"))
    if not files:
        files = sorted(DOWNLOADS.glob("*농수축산물*.csv"))
    return files


def slug(name: str, variety: str) -> str:
    s = re.sub(r"[^\w가-힣]", "", f"{name}_{variety}")
    return s[:40] or "ITEM"


def ticker_for(name: str, variety: str, idx: int) -> str:
    base = TICKER_MAP.get(name)
    if base:
        return base
    v = re.sub(r"[^A-Za-z0-9]", "", variety)[:3].upper()
    n = re.sub(r"[^A-Za-z0-9]", "", name)[:3].upper()
    return (n + v)[:6] or f"A{idx:02d}"


def norm_price(raw: str, unit_qty: str, unit_name: str) -> float | None:
    try:
        price = float(raw)
    except (TypeError, ValueError):
        return None
    if price <= 0:
        return None
    qty = 1.0
    if unit_qty:
        try:
            qty = float(unit_qty)
        except ValueError:
            qty = 1.0
    if unit_name == "g" and qty > 0:
        return price / qty * 1000
    if unit_name == "kg" and qty > 0:
        return price / qty
    return price


def categorize(name: str) -> str:
    if any(k in name for k in ("고기", "삼겹", "돼지", "쇠", "닭", "계란")):
        return "축산"
    if any(k in name for k in ("고등어", "참치", "오징어", "새우", "명태", "광어", "조기")):
        return "수산"
    if any(k in name for k in ("쌀", "콩", "밀")):
        return "곡물"
    return "농산"


def pick_variety(candidates: dict[str, int]) -> str:
    """Prefer the variety slug with the most daily observations."""
    return max(candidates, key=candidates.get)


def main():
    csv_files = discover_csv_files()
    if not csv_files:
        raise SystemExit(f"No CSV files in {DOWNLOADS}")

    print(f"Found {len(csv_files)} CSV files")

    variety_scores: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    meta: dict[str, dict] = {}

    for fp in csv_files:
        print(f"  scan {fp.name}...")
        try:
            f = open(fp, encoding="cp949", newline="")
        except OSError as e:
            print(f"    skip: {e}")
            continue
        with f:
            for row in csv.DictReader(f):
                if row.get("EXMN_SE_NM") != "소매":
                    continue
                if row.get("BULK_GRAD_NM") not in GRADES:
                    continue
                name = row["PDLT_NM"]
                if name not in NAME_SET:
                    continue
                sid = slug(name, row["SPCS_NM"])
                variety_scores[name][sid] += 1
                meta[sid] = {
                    "name": name,
                    "variety": row["SPCS_NM"],
                    "market": row["MRKT_NM"],
                    "unit": (
                        row.get("RTSL_SMT_UNIT_NM")
                        or row.get("WHSL_SMT_UNIT_NM")
                        or row.get("MTC_SMT_UNIT_NM")
                        or "건"
                    ),
                    "category": categorize(name),
                }

    chosen_sids: list[str] = []
    for pname in PRIORITY_NAMES:
        cands = variety_scores.get(pname)
        if not cands:
            continue
        sid = pick_variety(cands)
        if sid not in chosen_sids:
            chosen_sids.append(sid)

    if len(chosen_sids) < 8:
        all_ranked = sorted(
            ((sid, sum(variety_scores[n].values())) for n, vs in variety_scores.items() for sid in vs),
            key=lambda x: -x[1],
        )
        for sid, _ in all_ranked:
            if sid not in chosen_sids:
                chosen_sids.append(sid)
            if len(chosen_sids) >= 18:
                break

    chosen_set = frozenset(chosen_sids)
    print(f"Selected {len(chosen_sids)} symbols: {[meta[s]['name'] for s in chosen_sids]}")

    daily: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))

    for fp in csv_files:
        print(f"  load {fp.name}...")
        try:
            f = open(fp, encoding="cp949", newline="")
        except OSError:
            continue
        with f:
            for row in csv.DictReader(f):
                if row.get("EXMN_SE_NM") != "소매":
                    continue
                if row.get("BULK_GRAD_NM") not in GRADES:
                    continue
                if row["PDLT_NM"] not in NAME_SET:
                    continue
                sid = slug(row["PDLT_NM"], row["SPCS_NM"])
                if sid not in chosen_set:
                    continue
                unit_qty = (
                    row.get("RTSL_SMT_UNIT_MG")
                    or row.get("WHSL_SMT_UNIT_MG")
                    or row.get("MTC_SMT_UNIT_MG")
                    or ""
                )
                unit_name = (
                    row.get("RTSL_SMT_UNIT_NM")
                    or row.get("WHSL_SMT_UNIT_NM")
                    or row.get("MTC_SMT_UNIT_NM")
                    or ""
                )
                p = norm_price(row["PDLT_PRCE"], unit_qty, unit_name)
                if p is None:
                    continue
                ymd = row["PRCE_REG_YMD"]
                daily[ymd][sid].append(p)

    symbols = []
    history: dict[str, list] = {}
    for i, sid in enumerate(chosen_sids):
        m = meta[sid]
        series = []
        for ymd in sorted(daily.keys()):
            if sid not in daily[ymd]:
                continue
            avg = round(sum(daily[ymd][sid]) / len(daily[ymd][sid]))
            series.append({"date": ymd, "price": avg})
        symbols.append({
            "id": sid,
            "name": m["name"],
            "variety": m["variety"],
            "market": m["market"],
            "unit": m["unit"],
            "category": m["category"],
            "ticker": ticker_for(m["name"], m["variety"], i),
        })
        history[sid] = series

    all_dates = sorted({ymd for ymd in daily})
    date_from = all_dates[0] if all_dates else ""
    date_to = all_dates[-1] if all_dates else ""

    out = {
        "source": (
            f"농수축산물 유통정보(KAMIS) 공공데이터 — 소매 상품가 "
            f"({date_from[:4]}.{date_from[4:6]}.{date_from[6:8]} ~ "
            f"{date_to[:4]}.{date_to[4:6]}.{date_to[6:8]}, {len(csv_files)}개 파일)"
        ),
        "dateRange": {"from": date_from, "to": date_to},
        "symbols": symbols,
        "history": history,
    }

    DATA_OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(DATA_OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    mb = DATA_OUT.stat().st_size / (1024 * 1024)
    print(f"Wrote {len(symbols)} symbols, {len(all_dates)} days -> {DATA_OUT} ({mb:.2f} MB)")


if __name__ == "__main__":
    main()
