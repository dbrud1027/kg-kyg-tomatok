/** 벤치마크 리포트 렌더러 (Markdown / HTML) */

export interface SampleResult {
  index: number;
  file: string; // out 디렉터리 기준 상대 경로
  runtimeScore: number | null; // 파이프라인 품질 게이트가 본 점수
  attempts: number;
  ms: number;
  review: { overall: number; scores: Record<string, number | null>; issues: string[] } | null;
  error?: string;
}

export interface CaseResult {
  id: string;
  category: string;
  mode: 'generate' | 'edit';
  prompt: string;
  style: string;
  aspect: string;
  sourceFile?: string;
  samples: SampleResult[];
  quality: number | null;
  consistency: number | null;
  consistencyBasis: 'series-judge' | 'edit-preservation' | 'n/a';
  consistencyNotes?: string;
  pass: boolean;
  finalPrompt?: string;
}

export interface BenchReport {
  startedAt: string;
  finishedAt: string;
  models: { chat: string; image: string; judge: string };
  settings: { samples: number; gate: boolean; quality: string; maxAttempts: number; threshold: number; candidates: number };
  target: number;
  cases: CaseResult[];
  summary: { quality: number | null; consistency: number | null; passed: number; total: number };
}

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? '–' : v.toFixed(1));

export function renderMarkdown(r: BenchReport): string {
  const lines: string[] = [];
  lines.push(`# tomatok 이미지 하네스 벤치마크 리포트`);
  lines.push('');
  lines.push(`- 실행: ${r.startedAt} → ${r.finishedAt}`);
  lines.push(`- 모델: 이미지 \`${r.models.image}\` · 설계 \`${r.models.chat}\` · 심사 \`${r.models.judge}\``);
  lines.push(
    `- 설정: 샘플 ${r.settings.samples}장/케이스 · 품질 게이트 ${r.settings.gate ? 'ON' : 'OFF'} · quality=${r.settings.quality} · 최대 시도 ${r.settings.maxAttempts} · 기준 ${r.settings.threshold} · 후보 ${r.settings.candidates}`,
  );
  lines.push(`- 목표: 품질 ≥ ${r.target}, 일관성 ≥ ${r.target}`);
  lines.push(`- 품질 = 독립 심사 종합 점수(절대 루브릭) 샘플 평균`);
  lines.push('');
  lines.push(`## 요약`);
  lines.push('');
  lines.push(`| 지표 | 값 |`);
  lines.push(`|---|---|`);
  lines.push(`| 평균 품질 | **${fmt(r.summary.quality)}** |`);
  lines.push(`| 평균 일관성 | **${fmt(r.summary.consistency)}** |`);
  lines.push(`| 통과 케이스 | **${r.summary.passed}/${r.summary.total}** |`);
  lines.push('');
  lines.push(`## 케이스별 결과`);
  lines.push('');
  lines.push(`| 케이스 | 분류 | 품질 | 일관성 | 일관성 기준 | 통과 |`);
  lines.push(`|---|---|---|---|---|---|`);
  for (const c of r.cases) {
    lines.push(
      `| ${c.id} | ${c.category} | ${fmt(c.quality)} | ${fmt(c.consistency)} | ${c.consistencyBasis} | ${c.pass ? '✅' : '❌'} |`,
    );
  }
  lines.push('');
  for (const c of r.cases) {
    lines.push(`### ${c.id} — ${c.category}`);
    lines.push('');
    lines.push(`> ${c.prompt}`);
    lines.push('');
    for (const s of c.samples) {
      if (s.error) {
        lines.push(`- 샘플 ${s.index}: 오류 — ${s.error}`);
        continue;
      }
      lines.push(`- 샘플 ${s.index}: 심사 ${fmt(s.review?.overall)} · 시도 ${s.attempts} · ${(s.ms / 1000).toFixed(1)}s`);
      if (s.review?.issues.length) lines.push(`  - 이슈: ${s.review.issues.join(' / ')}`);
    }
    if (c.consistencyNotes) lines.push(`- 일관성 메모: ${c.consistencyNotes}`);
    lines.push('');
  }
  return lines.join('\n');
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function renderHtml(r: BenchReport): string {
  const badge = (v: number | null, target: number) =>
    `<span class="badge ${v !== null && v >= target ? 'ok' : 'bad'}">${fmt(v)}</span>`;
  const cases = r.cases
    .map((c) => {
      const ours = c.samples
        .map(
          (s) =>
            `<figure>${s.error ? `<div class="err">${esc(s.error)}</div>` : `<img src="${esc(s.file)}" loading="lazy" alt="">`}<figcaption>샘플 ${s.index} · ${fmt(s.review?.overall ?? null)}</figcaption></figure>`,
        )
        .join('');
      const source = c.sourceFile ? `<figure><img src="${esc(c.sourceFile)}" alt=""><figcaption>원본</figcaption></figure>` : '';
      return `<section>
  <header><h2>${esc(c.id)} <small>${esc(c.category)}</small></h2>
  <div>품질 ${badge(c.quality, r.target)} 일관성 ${badge(c.consistency, r.target)} ${c.pass ? '✅' : '❌'}</div></header>
  <p class="prompt">${esc(c.prompt)}</p>
  <div class="row">${source}<div class="group"><h3>tomatok</h3><div class="grid">${ours}</div></div></div>
  ${c.finalPrompt ? `<details><summary>최종 프롬프트</summary><pre>${esc(c.finalPrompt)}</pre></details>` : ''}
</section>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>tomatok 이미지 벤치마크</title>
<style>
:root{--tomato:#FF6F59;--peach:#FFD7A5;--lemon:#FCFFB5;--mint:#CCFFC0;--ink:#000;--paper:#fff}
body{margin:0;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:var(--paper);color:var(--ink)}
.top{background:var(--tomato);color:#fff;padding:20px 16px}.top h1{margin:0 0 6px;font-size:22px}
.summary{display:flex;gap:12px;flex-wrap:wrap;padding:16px}.card{background:var(--lemon);border-radius:12px;padding:12px 16px;min-width:140px}
.card b{display:block;font-size:24px}section{border-top:1px solid rgba(0,0,0,.08);padding:16px}
header{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}h2{margin:0;font-size:18px}h2 small{font-weight:400;color:rgba(0,0,0,.55)}
.prompt{background:var(--peach);border-radius:10px;padding:8px 12px}.row{display:flex;gap:16px;flex-wrap:wrap}.group{flex:1;min-width:260px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}figure{margin:0}img{width:100%;border-radius:8px;display:block}
figcaption{font-size:12px;color:rgba(0,0,0,.6);margin-top:4px}.badge{border-radius:999px;padding:2px 10px;font-weight:700}.ok{background:var(--mint)}.bad{background:var(--peach)}
.muted{color:rgba(0,0,0,.5);font-size:13px}.err{background:var(--peach);padding:20px;border-radius:8px;font-size:12px}pre{white-space:pre-wrap;font-size:12px;background:rgba(0,0,0,.04);padding:8px;border-radius:8px}
</style></head><body>
<div class="top"><h1>🍅 tomatok 이미지 하네스 벤치마크</h1><div>${esc(r.models.image)} · 게이트 ${r.settings.gate ? 'ON' : 'OFF'} · 샘플 ${r.settings.samples} · ${esc(r.finishedAt)}</div></div>
<div class="summary"><div class="card">평균 품질<b>${fmt(r.summary.quality)}</b></div><div class="card">평균 일관성<b>${fmt(r.summary.consistency)}</b></div><div class="card">통과<b>${r.summary.passed}/${r.summary.total}</b></div></div>
${cases}
</body></html>`;
}
