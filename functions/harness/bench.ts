/**
 * tomatok 이미지 하네스 벤치마크
 *
 *   npm run bench -- [--cases id1,id2] [--samples 3] [--no-gate] [--out harness/out/my-run] [--concurrency 2] [--no-tuning]
 *
 * 1) 각 케이스를 K회 생성(런타임 파이프라인과 동일한 코드 경로)
 * 2) 독립 심사(절대 루브릭, 런타임 품질 게이트와 같은 심사기)
 * 3) 일관성: 생성 케이스는 K장 시리즈 심사, 수정 케이스는 보존도 평균
 * 4) report.json / report.md / report.html / tuning-suggestions.md 작성
 */
import { existsSync, mkdirSync, readFileSync, copyFileSync, writeFileSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

import { MissingApiKeyError, requireAiConfig, type AiConfig } from '../src/ai/config';
import { createAiClient, type AiClient } from '../src/ai/openaiClient';
import { runImagePipeline } from '../src/ai/imagePipeline';
import { reviewImage } from '../src/ai/imageJudge';
import { QUALITY_DIRECTION, STYLE_PRESETS, normalizeAspect, normalizeStyle, type Aspect, type StyleId } from '../src/ai/imagePrompt';
import { rateConsistency, suggestTuning } from './benchJudges';
import { renderHtml, renderMarkdown, type BenchReport, type CaseResult, type SampleResult } from './report';

const HARNESS_DIR = resolve(__dirname);
const FUNCTIONS_DIR = resolve(HARNESS_DIR, '..');
const FIXTURE_DIR = join(HARNESS_DIR, 'out', 'fixtures');
const TARGET = 90;

interface BenchCase {
  id: string;
  category: string;
  mode: 'generate' | 'edit';
  prompt: string;
  style: string;
  aspect: string;
  source?: { prompt: string; style: string; aspect: string };
}

interface Args {
  cases: string[] | null;
  samples: number;
  gate: boolean;
  out: string | null;
  concurrency: number;
  tuning: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { cases: null, samples: 3, gate: true, out: null, concurrency: 2, tuning: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--cases') args.cases = next().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--samples') args.samples = Math.max(1, Math.min(8, Number(next()) || 3));
    else if (a === '--no-gate') args.gate = false;
    else if (a === '--out') args.out = next();
    else if (a === '--concurrency') args.concurrency = Math.max(1, Math.min(6, Number(next()) || 2));
    else if (a === '--no-tuning') args.tuning = false;
    else if (a === '--help' || a === '-h') {
      console.log('usage: npm run bench -- [--cases a,b] [--samples 3] [--no-gate] [--out dir] [--concurrency 2] [--no-tuning]');
      process.exit(0);
    }
  }
  return args;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

async function getOrCreateSource(client: AiClient, cfg: AiConfig, c: BenchCase): Promise<string> {
  mkdirSync(FIXTURE_DIR, { recursive: true });
  const path = join(FIXTURE_DIR, `${c.id}_source.png`);
  if (existsSync(path)) return path;
  console.log(`  · 수정용 원본 생성: ${c.id}`);
  const src = c.source!;
  const r = await runImagePipeline(client, cfg, {
    mode: 'generate',
    prompt: src.prompt,
    style: normalizeStyle(src.style),
    aspect: normalizeAspect(src.aspect),
    gate: false,
  });
  writeFileSync(path, r.image);
  return path;
}

async function runCase(client: AiClient, cfg: AiConfig, c: BenchCase, args: Args, outDir: string): Promise<CaseResult> {
  const style: StyleId = normalizeStyle(c.style);
  const aspect: Aspect = normalizeAspect(c.aspect);
  const caseDir = join(outDir, c.id);
  mkdirSync(caseDir, { recursive: true });

  let sourceImage: Buffer | undefined;
  let sourceFile: string | undefined;
  if (c.mode === 'edit') {
    const srcPath = await getOrCreateSource(client, cfg, c);
    sourceImage = readFileSync(srcPath);
    const copied = join(caseDir, 'source.png');
    copyFileSync(srcPath, copied);
    sourceFile = relative(outDir, copied).replace(/\\/g, '/');
  }

  let finalPrompt: string | undefined;
  const images: Buffer[] = [];
  const samples = await mapLimit(Array.from({ length: args.samples }, (_, i) => i + 1), args.concurrency, async (index): Promise<SampleResult> => {
    const t0 = Date.now();
    try {
      const r = await runImagePipeline(client, cfg, {
        mode: c.mode,
        prompt: c.prompt,
        style,
        aspect,
        sourceImage,
        gate: args.gate,
      });
      finalPrompt ??= r.finalPrompt;
      const file = join(caseDir, `sample_${index}.png`);
      writeFileSync(file, r.image);
      images[index - 1] = r.image;

      // 독립 심사(게이트와 별개로 다시 채점)
      const review = await reviewImage(client, cfg, { image: r.image, userPrompt: c.prompt, mode: c.mode, spec: r.spec, source: sourceImage }).catch(() => null);
      return {
        index,
        file: relative(outDir, file).replace(/\\/g, '/'),
        runtimeScore: r.score,
        attempts: r.attempts,
        ms: Date.now() - t0,
        review: review ? { overall: review.overall, scores: { ...review.scores }, issues: review.issues } : null,
      };
    } catch (err) {
      return { index, file: '', runtimeScore: null, attempts: 0, ms: Date.now() - t0, review: null, error: (err as Error).message };
    }
  });

  // 품질: 독립 심사 종합 점수(절대 루브릭)의 샘플 평균
  const ok = samples.filter((s) => !s.error);
  const quality = mean(ok.flatMap((s) => (s.review ? [s.review.overall] : [])));

  // 일관성
  let consistency: number | null = null;
  let consistencyBasis: CaseResult['consistencyBasis'] = 'n/a';
  let consistencyNotes: string | undefined;
  if (c.mode === 'edit') {
    const pres = ok.flatMap((s) => (typeof s.review?.scores.preservation === 'number' ? [s.review.scores.preservation as number] : []));
    if (pres.length) {
      consistency = mean(pres);
      consistencyBasis = 'edit-preservation';
    }
  }
  const okImages = images.filter(Boolean);
  if (consistency === null && okImages.length >= 2) {
    try {
      const cr = await rateConsistency(client, cfg, { prompt: c.prompt, images: okImages });
      consistency = cr.consistency;
      consistencyBasis = 'series-judge';
      consistencyNotes = `subject ${cr.subject} · style ${cr.style} · palette ${cr.palette} — ${cr.notes}`;
    } catch (err) {
      console.warn(`    일관성 심사 실패(${c.id}):`, (err as Error).message);
    }
  }

  return {
    id: c.id,
    category: c.category,
    mode: c.mode,
    prompt: c.prompt,
    style,
    aspect,
    sourceFile,
    samples,
    quality,
    consistency,
    consistencyBasis,
    consistencyNotes,
    pass: quality !== null && quality >= TARGET && consistency !== null && consistency >= TARGET,
    finalPrompt,
  };
}

function digestFor(report: BenchReport): string {
  return report.cases
    .map((c) => {
      const issues = c.samples.flatMap((s) => s.review?.issues ?? []);
      return `- ${c.id} (${c.category}, style=${c.style}, mode=${c.mode}) quality=${c.quality ?? '–'} consistency=${c.consistency ?? '–'} pass=${c.pass}
  issues: ${issues.slice(0, 8).join(' | ') || '-'}
  consistency notes: ${c.consistencyNotes ?? '-'}`;
    })
    .join('\n');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const envPath = join(FUNCTIONS_DIR, '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  // OpenAI 키는 에뮬레이터와 같은 로컬 시크릿 파일에서 읽음
  const secretPath = join(FUNCTIONS_DIR, '.secret.local');
  if (existsSync(secretPath)) process.loadEnvFile(secretPath);

  let cfg: AiConfig;
  try {
    cfg = requireAiConfig();
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      console.error(`✖ ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  const client = createAiClient(cfg);

  const file = JSON.parse(readFileSync(join(HARNESS_DIR, 'prompts.json'), 'utf8')) as { cases: BenchCase[] };
  const cases = args.cases ? file.cases.filter((c) => args.cases!.includes(c.id)) : file.cases;
  if (cases.length === 0) {
    console.error('✖ 실행할 케이스가 없습니다. --cases 값을 확인하세요.');
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = resolve(args.out ?? join(HARNESS_DIR, 'out', `${stamp}${args.gate ? '' : '-nogate'}`));
  mkdirSync(outDir, { recursive: true });
  console.log(`▶ 벤치마크 시작: ${cases.length}개 케이스 × ${args.samples} 샘플, 게이트 ${args.gate ? 'ON' : 'OFF'}\n  출력: ${outDir}`);

  const startedAt = new Date().toISOString();
  const results: CaseResult[] = [];
  for (const c of cases) {
    console.log(`\n■ ${c.id} (${c.category})`);
    const r = await runCase(client, cfg, c, args, outDir);
    results.push(r);
    console.log(`  품질 ${r.quality ?? '–'} · 일관성 ${r.consistency ?? '–'} (${r.consistencyBasis}) → ${r.pass ? 'PASS' : 'FAIL'}`);
    // 중간 저장(긴 실행 중단 대비)
    writeFileSync(join(outDir, 'report.partial.json'), JSON.stringify(results, null, 2));
  }

  const qualities = results.flatMap((r) => (r.quality !== null ? [r.quality] : []));
  const consistencies = results.flatMap((r) => (r.consistency !== null ? [r.consistency] : []));
  const report: BenchReport = {
    startedAt,
    finishedAt: new Date().toISOString(),
    models: { chat: cfg.chatModel, image: cfg.imageModel, judge: cfg.judgeModel },
    settings: { samples: args.samples, gate: args.gate, quality: cfg.imageQuality, maxAttempts: cfg.maxAttempts, threshold: cfg.threshold, candidates: cfg.candidates },
    target: TARGET,
    cases: results,
    summary: {
      quality: mean(qualities),
      consistency: mean(consistencies),
      passed: results.filter((r) => r.pass).length,
      total: results.length,
    },
  };

  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(outDir, 'report.md'), renderMarkdown(report));
  writeFileSync(join(outDir, 'report.html'), renderHtml(report));

  if (args.tuning) {
    try {
      const presets = Object.values(STYLE_PRESETS)
        .map((p) => `- ${p.id}: ${p.direction} | craft: ${p.craft} | avoid: ${p.avoid.join(', ')}`)
        .join('\n');
      const md = await suggestTuning(client, cfg, digestFor(report), `${presets}\n\nQUALITY_DIRECTION: ${QUALITY_DIRECTION}`);
      writeFileSync(join(outDir, 'tuning-suggestions.md'), `# 튜닝 제안 (자동 생성)\n\n${md}\n`);
    } catch (err) {
      console.warn('튜닝 제안 생성 실패:', (err as Error).message);
    }
  }

  console.log(
    `\n✔ 완료 — 평균 품질 ${report.summary.quality ?? '–'} · 평균 일관성 ${report.summary.consistency ?? '–'} · 통과 ${report.summary.passed}/${report.summary.total}`,
  );
  console.log(`  리포트: ${join(outDir, 'report.html')}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
