import { describe, expect, it } from 'vitest';
import { runImagePipeline, callWithParamFallback } from './imagePipeline';
import { readConfig } from './config';
import { createFakeClient, reviewJson, specJson, TINY_PNG_B64 } from './testUtil';

const cfg = { ...readConfig({ OPENAI_API_KEY: 'test' }), maxAttempts: 3, threshold: 88, candidates: 1 };

describe('runImagePipeline', () => {
  it('retries below threshold and stops once the gate passes', async () => {
    const { client, calls } = createFakeClient({
      structured: { image_spec: [specJson(), specJson({ lighting: 'warm rim light' })], image_review: [reviewJson(70), reviewJson(92)] },
    });
    const stages: string[] = [];
    const r = await runImagePipeline(client, cfg, {
      mode: 'generate',
      prompt: '손 흔드는 토마토',
      style: '3d',
      aspect: 'square',
      onStage: (s, a) => stages.push(`${s}:${a}`),
    });
    expect(r.attempts).toBe(2);
    expect(r.score).toBe(92);
    expect(calls.generate).toHaveLength(2);
    expect(String(calls.generate[1].prompt)).toContain('warm rim light');
    expect(calls.generate[0].size).toBe('1024x1024');
    expect(calls.generate[0].complexity).toBe('low');
    expect(stages).toEqual(['planning:1', 'generating:1', 'reviewing:1', 'refining:2', 'generating:2', 'reviewing:2']);
    // 재설계 요청에 심사 피드백이 포함됨
    const refineCall = calls.responses.filter((c) => (c.text as { format: { name: string } }).format.name === 'image_spec')[1];
    expect(JSON.stringify(refineCall.input)).toContain('lighting is flat');
  });

  it('returns the best attempt when the gate is never passed', async () => {
    const { client, calls } = createFakeClient({
      structured: { image_spec: [specJson()], image_review: [reviewJson(80), reviewJson(60), reviewJson(70)] },
    });
    const r = await runImagePipeline(client, cfg, { mode: 'generate', prompt: 'x', style: 'auto', aspect: 'portrait' });
    expect(r.attempts).toBe(3);
    expect(r.score).toBe(80);
    expect(r.history.map((h) => h.score)).toEqual([80, 60, 70]);
    expect(calls.generate[0].size).toBe('1024x1536');
  });

  it('does not fail when planner and judge fail (fallback prompt, null score)', async () => {
    const { client, calls } = createFakeClient({
      structured: { image_spec: [new Error('planner down')], image_review: [new Error('judge down')] },
    });
    const r = await runImagePipeline(client, cfg, { mode: 'generate', prompt: '노을 지는 바다', style: 'watercolor', aspect: 'landscape' });
    expect(r.score).toBeNull();
    expect(r.attempts).toBe(1);
    expect(r.spec).toBeNull();
    expect(String(calls.generate[0].prompt)).toContain('노을 지는 바다');
    expect(r.image.toString('base64')).toBe(TINY_PNG_B64);
    expect(r.w).toBe(1);
  });

  it('skips the planner when enhance=false and the judge when gate=false', async () => {
    const { client, calls } = createFakeClient();
    const r = await runImagePipeline(client, cfg, { mode: 'generate', prompt: 'p', style: 'auto', aspect: 'square', enhance: false, gate: false });
    expect(calls.responses).toHaveLength(0);
    expect(r.attempts).toBe(1);
    expect(r.review).toBeNull();
  });

  it('edit mode sends the source image and keeps its aspect', async () => {
    const { client, calls } = createFakeClient({ structured: { image_spec: [specJson({ edit_instructions: 'Make it night.' })], image_review: [reviewJson(95)] } });
    const r = await runImagePipeline(client, cfg, {
      mode: 'edit',
      prompt: '밤으로 바꿔줘',
      style: 'auto',
      aspect: 'landscape',
      sourceImage: Buffer.from(TINY_PNG_B64, 'base64'),
    });
    expect(calls.edit).toHaveLength(1);
    expect(calls.generate).toHaveLength(0);
    expect(calls.edit[0].size).toBe('1024x1024'); // 1x1 원본 → square
    expect('input_fidelity' in calls.edit[0]).toBe(false); // 기본값: 보내지 않음
    expect(r.score).toBe(95);
  });

  it('picks the best of multiple candidates', async () => {
    const { client } = createFakeClient({ structured: { image_spec: [specJson()], image_review: [reviewJson(85), reviewJson(93)] } });
    const r = await runImagePipeline(client, { ...cfg, candidates: 2 }, { mode: 'generate', prompt: 'p', style: 'auto', aspect: 'square' });
    expect(r.score).toBe(93);
    expect(r.attempts).toBe(1);
  });
});

describe('callWithParamFallback', () => {
  it('drops an unsupported optional parameter on 400 and retries', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const err = Object.assign(new Error("Unknown parameter: 'complexity'."), { status: 400 });
    const res = await callWithParamFallback(async (p: Record<string, unknown>) => {
      seen.push(p);
      if ('complexity' in p) throw err;
      return { created: 0, data: [{ b64_json: TINY_PNG_B64 }] };
    }, { model: 'm', prompt: 'p', complexity: 'high' });
    expect(res.data?.length).toBe(1);
    expect(seen).toHaveLength(2);
    expect('complexity' in seen[1]).toBe(false);
  });

  it('rethrows other errors', async () => {
    const err = Object.assign(new Error('rate limited'), { status: 429 });
    await expect(callWithParamFallback(async () => { throw err; }, { complexity: 'low' })).rejects.toThrow('rate limited');
  });
});
