/** AI market events — random shocks layered on public price data */

const EVENTS = [
  {
    title: "태풍 예보로 해상 수산물 수급 우려",
    categories: ["수산"],
    impact: [0.04, 0.14],
  },
  {
    title: "장마 전선 붕괴 — 채소류 공급 차질",
    categories: ["농산"],
    impact: [0.03, 0.12],
  },
  {
    title: "김장철 수요 급증, 배추·무 관련 품목 주목",
    filter: (s) => /배추|무|고춧|젓/.test(s.name),
    impact: [0.05, 0.18],
  },
  {
    title: "수확기 본격화 — 산지 출하량 증가",
    categories: ["농산", "곡물"],
    impact: [-0.12, -0.04],
  },
  {
    title: "식품 안전 이슈 보도, 소비 심리 위축",
    impact: [-0.1, -0.03],
  },
  {
    title: "K-푸드 수출 호조 — 국산 농산물 수요 기대",
    categories: ["농산"],
    impact: [0.02, 0.09],
  },
  {
    title: "유가 하락으로 운송비 절감, 도매가 안정",
    impact: [-0.05, 0.02],
  },
  {
    title: "폭염 장기화 — 시설재배 과일·채소 프리미엄",
    filter: (s) => /토마토|포도|멜론|딸기|호박/.test(s.name),
    impact: [0.04, 0.11],
  },
  {
    title: "저출산·고령화 대비 건강식 트렌드",
    filter: (s) => /버섯|미역|다시마|토마토/.test(s.name),
    impact: [0.03, 0.1],
  },
  {
    title: "원재료 가격 인하 — 가공·조미 품목 조정",
    filter: (s) => /젓|염|가루|장/.test(s.name),
    impact: [-0.08, -0.02],
  },
  {
    title: "축산물 검역 강화 — 수입 대체 수요",
    categories: ["축산"],
    impact: [0.05, 0.15],
  },
  {
    title: "소비쿠폰 지급 — 전 품목 거래 활성화",
    impact: [0.01, 0.06],
  },
  {
    title: "환율 급등 — 수입 농산물 가격 상승 압력",
    impact: [0.02, 0.08],
  },
  {
    title: "대형마트 할인전 — 소매가 일시 하락",
    impact: [-0.07, -0.01],
  },
];

function randBetween(min, max) {
  return min + Math.random() * (max - min);
}

function pickEvent() {
  return EVENTS[Math.floor(Math.random() * EVENTS.length)];
}

function targetsForEvent(evt, symbols) {
  if (evt.filter) {
    return symbols.filter((s) => evt.filter(s));
  }
  if (evt.categories?.length) {
    return symbols.filter((s) => evt.categories.includes(s.category));
  }
  return symbols;
}

/**
 * Apply one AI event; returns log entry and updated multipliers map.
 */
export function applyAiEvent(symbols, multipliers) {
  const evt = pickEvent();
  const [lo, hi] = evt.impact;
  const delta = randBetween(lo, hi);
  let targets = targetsForEvent(evt, symbols);
  if (!targets.length) targets = symbols;

  const next = { ...multipliers };
  const names = [];
  for (const sym of targets) {
    const prev = next[sym.id] ?? 1;
    next[sym.id] = prev * (1 + delta);
    names.push(sym.name);
  }

  const pct = (delta * 100).toFixed(1);
  const sign = delta >= 0 ? "+" : "";
  const sample = names.slice(0, 3).join(", ") + (names.length > 3 ? ` 외 ${names.length - 3}종` : "");

  return {
    multipliers: next,
    log: {
      title: evt.title,
      detail: `${sample} · AI 조정 ${sign}${pct}%`,
      impact: delta,
      at: Date.now(),
    },
  };
}

export function maybeApplyEvent(symbols, multipliers, probability = 0.55) {
  if (Math.random() > probability) {
    return { multipliers, log: null };
  }
  return applyAiEvent(symbols, multipliers);
}
