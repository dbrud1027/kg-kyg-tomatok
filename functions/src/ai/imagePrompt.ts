/**
 * 이미지 프롬프트 엔진
 *  1) planImageSpec  — 사용자 문장 → 구조화된 아트 디렉션 스펙(JSON Schema strict)
 *  2) renderPrompt   — 스펙 + 스타일 프리셋 + 품질 디렉션 → 결정적 영어 프롬프트
 *  3) fallbackPrompt — 플래너 실패/자동 보정 OFF 시 템플릿 프롬프트
 *
 * 원칙: 사용자가 명시한 내용은 절대 바꾸지 않는다(원문을 항상 최우선 지시로 첨부).
 *       "8k, trending" 같은 키워드 나열 대신 구체적인 촬영·조명·구도 디렉션을 쓴다.
 */
import type { AiClient } from './openaiClient';
import type { AiConfig } from './config';
import { toDataUrl } from './imageUtil';

export type ImageMode = 'generate' | 'edit';
export type Aspect = 'square' | 'landscape' | 'portrait';
export const STYLE_IDS = ['auto', 'photo', 'illustration', '3d', 'anime', 'watercolor', 'cinematic', 'sticker', 'minimal'] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export interface StylePreset {
  id: StyleId;
  label: string;
  /** 렌더 시 들어가는 구체적 아트 디렉션 */
  direction: string;
  /** 해당 스타일에서 특히 피해야 할 것 */
  avoid: string[];
  /** 스타일 고유 품질 기준(조명·재질 등) */
  craft: string;
}

export const STYLE_PRESETS: Record<StyleId, StylePreset> = {
  auto: {
    id: 'auto',
    label: '자동',
    direction: '',
    avoid: [],
    craft: '',
  },
  photo: {
    id: 'photo',
    label: '사진',
    direction:
      'Photorealistic photograph, as if shot on a full-frame camera with a high-quality prime lens. Physically plausible natural light, true-to-life skin, fabric and material textures, gentle film-like highlight roll-off, shallow depth of field only where it helps isolate the subject.',
    avoid: ['plastic or waxy skin', 'over-smoothing', 'HDR halos', 'oversaturated colors', 'CGI or render look', 'uncanny faces'],
    craft: 'Accurate exposure with detail retained in highlights and shadows; realistic pores and fine hair strands; believable reflections and contact shadows.',
  },
  illustration: {
    id: 'illustration',
    label: '일러스트',
    direction:
      'Polished contemporary editorial illustration: confident, deliberate line work and shape language, rich but controlled palette, subtle paper-grain texture, clear focal hierarchy and graphic readability.',
    avoid: ['muddy colors', 'inconsistent line weight', 'generic clip-art look', 'random scribbles'],
    craft: 'Clean silhouettes, intentional negative space, harmonious limited palette with one accent color.',
  },
  '3d': {
    id: '3d',
    label: '3D',
    direction:
      'Premium stylized 3D render in the quality of a feature animation still: soft global illumination, physically based materials with subsurface scattering on organic surfaces, studio softbox key light with a gentle rim light, subtle ambient occlusion, appealing rounded proportions.',
    avoid: ['low-poly artifacts', 'noisy render', 'flat lighting', 'harsh specular blowouts', 'toy-like cheap plastic'],
    craft: 'Smooth bevels, believable material response (matte vs glossy), soft contact shadows grounding every object.',
  },
  anime: {
    id: 'anime',
    label: '애니메',
    direction:
      'High-end Japanese anime key visual: clean expressive line art, cel shading with soft gradient highlights, luminous painterly background with atmospheric perspective, carefully designed color script.',
    avoid: ['off-model faces', 'messy line art', 'inconsistent eye size', 'muddy shading'],
    craft: 'Crisp line weight variation, expressive eyes with clear catch-lights, lively hair silhouettes, dramatic but readable lighting.',
  },
  watercolor: {
    id: 'watercolor',
    label: '수채화',
    direction:
      'Traditional watercolor painting on cold-press paper: transparent layered washes, soft wet-in-wet blooms, crisp dry-brush accents, visible paper texture, restrained palette with preserved luminous whites.',
    avoid: ['digital airbrush look', 'opaque flat fills', 'overworked muddy pigment', 'vector-clean edges everywhere'],
    craft: 'Natural pigment granulation, controlled edge variety (lost and found edges), elegant economy of strokes.',
  },
  cinematic: {
    id: 'cinematic',
    label: '시네마틱',
    direction:
      'Cinematic film still: widescreen storytelling composition, motivated practical lighting, volumetric atmosphere, rich color grade with complementary tones, shallow depth of field and subtle film grain.',
    avoid: ['flat even lighting', 'stock-photo staging', 'crushed blacks without detail', 'teal-orange overgrading'],
    craft: 'Clear foreground/midground/background layering, light shaping faces, purposeful negative space that suggests narrative.',
  },
  sticker: {
    id: 'sticker',
    label: '이모티콘',
    direction:
      'Cute messenger sticker / emoticon art: one centered character with an exaggerated, expressive pose and face, bold clean outline, simple flat shapes with soft cel shading, plain solid light background, instantly readable at small size.',
    avoid: ['busy background', 'thin weak outlines', 'too many small details', 'multiple characters unless requested', 'cropped limbs'],
    craft: 'Chunky rounded proportions, strong silhouette, 2–3 tone shading, a subtle white outer outline like a die-cut sticker.',
  },
  minimal: {
    id: 'minimal',
    label: '미니멀',
    direction:
      'Minimalist modern design: generous negative space, a few precise geometric forms, limited harmonious palette of 2–4 colors, flat or very soft lighting, strong and simple silhouette.',
    avoid: ['clutter', 'gradients everywhere', 'too many colors', 'decorative noise'],
    craft: 'Mathematically balanced layout, crisp edges, deliberate color contrast for the focal element.',
  },
};

/** 모든 결과에 공통으로 붙는 쇼케이스급 품질 디렉션(구체적 아트 디렉션으로 표현). */
export const QUALITY_DIRECTION =
  'Showcase-quality art direction: one clear focal point and an intentional composition (rule of thirds or strong symmetry) with layered foreground, midground and background; sophisticated lighting with soft shadows, natural falloff and a subtle rim or bounce light separating the subject from the background; a cohesive, harmonious color palette with controlled saturation and pleasing value contrast; rich yet clean micro-detail and believable materials; correct anatomy, hands and perspective; crisp focus on the subject; a refined, gallery-worthy finish.';

export const UNIVERSAL_AVOID = [
  'watermarks, signatures or logos',
  'extra or fused fingers and limbs',
  'distorted or asymmetric faces',
  'duplicated subjects',
  'cluttered, confusing composition',
  'muddy or washed-out colors',
  'blurry or smeared areas',
  'compression artifacts',
  'borders or frames',
];

export const ASPECT_SIZES: Record<Aspect, { w: number; h: number }> = {
  square: { w: 1024, h: 1024 },
  landscape: { w: 1536, h: 1024 },
  portrait: { w: 1024, h: 1536 },
};

export function sizeFor(aspect: Aspect): string {
  const s = ASPECT_SIZES[aspect] ?? ASPECT_SIZES.square;
  return `${s.w}x${s.h}`;
}

/** 원본 이미지 비율에 가장 가까운 표준 크기(수정 모드). */
export function aspectForDimensions(w: number, h: number): Aspect {
  const r = w / h;
  if (r > 1.2) return 'landscape';
  if (r < 0.83) return 'portrait';
  return 'square';
}

export function normalizeStyle(style: unknown): StyleId {
  return typeof style === 'string' && (STYLE_IDS as readonly string[]).includes(style) ? (style as StyleId) : 'auto';
}

export function normalizeAspect(aspect: unknown): Aspect {
  return aspect === 'landscape' || aspect === 'portrait' || aspect === 'square' ? aspect : 'square';
}

// ---------------------------------------------------------------------------
// 스펙
// ---------------------------------------------------------------------------

export interface ImageSpec {
  language: string;
  intent_summary: string;
  subject: string;
  subject_details: string[];
  action: string;
  setting: string;
  style_medium: string;
  composition: string;
  camera: string;
  lighting: string;
  color_palette: string;
  mood: string;
  /** 이미지 안에 그대로 렌더링해야 할 문자열(원문 그대로, 번역 금지) */
  text_in_image: string[];
  negative: string[];
  complexity: 'low' | 'medium' | 'high';
  /** 수정 모드: 반드시 보존할 요소 */
  preserve: string[];
  /** 수정 모드: 바꿀 내용(영어, 구체적으로) */
  edit_instructions: string;
}

const strArr = { type: 'array', items: { type: 'string' } } as const;

export const IMAGE_SPEC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'language',
    'intent_summary',
    'subject',
    'subject_details',
    'action',
    'setting',
    'style_medium',
    'composition',
    'camera',
    'lighting',
    'color_palette',
    'mood',
    'text_in_image',
    'negative',
    'complexity',
    'preserve',
    'edit_instructions',
  ],
  properties: {
    language: { type: 'string', description: 'ISO code of the user request language, e.g. ko, en' },
    intent_summary: { type: 'string', description: 'One English sentence: what the user wants.' },
    subject: { type: 'string' },
    subject_details: strArr,
    action: { type: 'string' },
    setting: { type: 'string' },
    style_medium: { type: 'string' },
    composition: { type: 'string' },
    camera: { type: 'string' },
    lighting: { type: 'string' },
    color_palette: { type: 'string' },
    mood: { type: 'string' },
    text_in_image: { ...strArr, description: 'Exact strings the user asked to appear in the image, verbatim, never translated.' },
    negative: strArr,
    complexity: { type: 'string', enum: ['low', 'medium', 'high'] },
    preserve: strArr,
    edit_instructions: { type: 'string' },
  },
} as const;

export const PLANNER_INSTRUCTIONS = `You are the art director of a premium image studio whose output must reach professional showcase quality while following the client's request exactly.
Convert the client's request (often Korean) into a precise English art-direction spec.

Rules:
1. Never change, drop or "improve away" anything the client explicitly asked for (subject, count, colors, clothing, text, style, mood). Keep proper nouns.
2. Fill unspecified fields with tasteful, concrete choices that maximize visual quality: specific lighting setups (e.g. "soft window light from camera left with warm bounce"), lens/framing ("85mm portrait, eye level, head-and-shoulders"), composition ("subject on left third, leading lines toward"), a named palette ("muted terracotta, cream and sage"), materials and textures.
3. text_in_image: copy only the exact text the client wants rendered, verbatim and in the original language/script (Korean stays Korean). Empty if no text was requested. Never invent text.
4. negative: concrete things to avoid for THIS image (e.g. "no people in background").
5. complexity: low for single subjects or simple edits, medium for scenes, high for many elements, dense text or strict layouts.
6. Edit mode: describe in edit_instructions exactly what changes (English, imperative, specific). In preserve list everything that must stay identical (identity, face, pose, composition, background, lighting, colors not mentioned). For generate mode set preserve to [] and edit_instructions to "".
7. If a style preset is given, align style_medium with it unless the client explicitly asked for a different style.
8. If this is a revision, keep everything that worked and fix the reviewer's issues concretely.
Write all fields in English except text_in_image.`;

export interface PlanRequest {
  userPrompt: string;
  mode: ImageMode;
  style: StyleId;
  aspect: Aspect;
  hasMask?: boolean;
  /** 수정 모드에서 원본을 보여주면 보존 목록이 정확해짐 */
  sourceImage?: Buffer;
  refine?: { previousSpec: ImageSpec | null; issues: string[]; fixInstructions: string };
  safetyId?: string;
}

export async function planImageSpec(client: AiClient, cfg: Pick<AiConfig, 'chatModel'>, req: PlanRequest): Promise<ImageSpec> {
  const preset = STYLE_PRESETS[req.style];
  const lines = [
    `Mode: ${req.mode}`,
    `Aspect: ${req.aspect}`,
    `Style preset: ${req.style}${preset.direction ? ` — ${preset.direction}` : ' (choose the best style for the request)'}`,
    req.mode === 'edit' && req.hasMask ? 'A mask is provided: only the masked area should change.' : '',
    `Client request (verbatim): """${req.userPrompt}"""`,
  ];
  if (req.refine) {
    lines.push(
      'This is a REVISION. Previous spec:',
      JSON.stringify(req.refine.previousSpec ?? {}),
      `Reviewer issues: ${req.refine.issues.join(' | ') || '(none listed)'}`,
      `Reviewer fix instructions: ${req.refine.fixInstructions || '(none)'}`,
    );
  }
  const content: Array<{ type: 'input_text'; text: string } | { type: 'input_image'; image_url: string; detail: 'low' }> = [
    { type: 'input_text', text: lines.filter(Boolean).join('\n') },
  ];
  if (req.sourceImage) {
    content.push({ type: 'input_image', image_url: toDataUrl(req.sourceImage), detail: 'low' });
  }
  const res = await client.createResponse({
    model: cfg.chatModel,
    instructions: PLANNER_INSTRUCTIONS,
    input: [{ role: 'user', content }],
    reasoning: { effort: 'low' },
    text: { format: { type: 'json_schema', name: 'image_spec', schema: IMAGE_SPEC_SCHEMA as unknown as Record<string, unknown>, strict: true } },
    ...(req.safetyId ? { safety_identifier: req.safetyId } : {}),
  });
  return parseSpec(res.output_text);
}

export function parseSpec(text: string): ImageSpec {
  const raw = JSON.parse(text) as Partial<ImageSpec>;
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const a = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : []);
  const complexity = raw.complexity === 'low' || raw.complexity === 'medium' || raw.complexity === 'high' ? raw.complexity : 'medium';
  if (!s(raw.subject) && !s(raw.edit_instructions)) throw new Error('planner returned an empty spec');
  return {
    language: s(raw.language) || 'ko',
    intent_summary: s(raw.intent_summary),
    subject: s(raw.subject),
    subject_details: a(raw.subject_details),
    action: s(raw.action),
    setting: s(raw.setting),
    style_medium: s(raw.style_medium),
    composition: s(raw.composition),
    camera: s(raw.camera),
    lighting: s(raw.lighting),
    color_palette: s(raw.color_palette),
    mood: s(raw.mood),
    text_in_image: Array.isArray(raw.text_in_image) ? raw.text_in_image.filter((x): x is string => typeof x === 'string' && x !== '') : [],
    negative: a(raw.negative),
    complexity,
    preserve: a(raw.preserve),
    edit_instructions: s(raw.edit_instructions),
  };
}

// ---------------------------------------------------------------------------
// 렌더링
// ---------------------------------------------------------------------------

function sentence(label: string, value: string | undefined): string | null {
  const v = (value ?? '').trim();
  if (!v || /^(none|n\/a|unspecified|-)$/i.test(v)) return null;
  return `${label}: ${v.replace(/\s*\.$/, '')}.`;
}

function quoteExact(text: string): string {
  // 따옴표가 섞여 있어도 원문 그대로 유지되도록 꺾쇠 따옴표 사용
  return `“${text}”`;
}

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const it of items) {
    const key = it.toLowerCase().trim();
    if (key && !seen.has(key)) {
      seen.add(key);
      out.push(it.trim());
    }
  }
  return out;
}

export interface RenderOptions {
  userPrompt: string;
  aspect: Aspect;
}

/** 결정적 템플릿: 같은 스펙 → 항상 같은 프롬프트(일관성의 기반). */
export function renderPrompt(spec: ImageSpec, style: StyleId, mode: ImageMode, opts: RenderOptions): string {
  const preset = STYLE_PRESETS[style];
  const parts: string[] = [];
  const orientation =
    opts.aspect === 'landscape' ? 'a landscape (3:2)' : opts.aspect === 'portrait' ? 'a portrait (2:3)' : 'a square (1:1)';

  if (mode === 'edit') {
    parts.push('Edit the provided image.');
    parts.push(sentence('Change', spec.edit_instructions) ?? 'Change: apply the client request below.');
    const keep = dedupe([...spec.preserve, 'the identity and facial features of any person or character', 'everything not mentioned in the change']);
    parts.push(`Keep exactly as in the original: ${keep.join('; ')}. Match the original lighting direction, perspective, grain and color temperature so the edit is seamless.`);
    if (preset.direction) parts.push(`Style for the changed result: ${preset.direction}`);
  } else {
    const medium = spec.style_medium || (preset.direction ? preset.label : 'image');
    parts.push(`Create ${orientation} ${medium}.`);
    const subject = [spec.subject, ...spec.subject_details].filter(Boolean).join(', ');
    parts.push(sentence('Subject', subject) ?? '');
    parts.push(sentence('Action and pose', spec.action) ?? '');
    parts.push(sentence('Setting', spec.setting) ?? '');
    parts.push(sentence('Composition', spec.composition) ?? '');
    parts.push(sentence('Camera and framing', spec.camera) ?? '');
    parts.push(sentence('Lighting', spec.lighting) ?? '');
    parts.push(sentence('Color palette', spec.color_palette) ?? '');
    parts.push(sentence('Mood', spec.mood) ?? '');
    if (preset.direction) parts.push(`Style direction: ${preset.direction}`);
    if (preset.craft) parts.push(`Craft details: ${preset.craft}`);
  }

  if (spec.text_in_image.length > 0) {
    const texts = spec.text_in_image.map(quoteExact).join(', ');
    parts.push(
      `Typography: render exactly this text and nothing else: ${texts}. Spell every character exactly as given (keep Korean Hangul as-is, do not translate), with clean, legible, well-kerned lettering integrated into the design.`,
    );
  } else if (mode === 'generate') {
    parts.push('No text, letters, captions or watermarks anywhere in the image.');
  }

  parts.push(`Quality direction: ${QUALITY_DIRECTION}`);
  const avoid = dedupe([...spec.negative, ...preset.avoid, ...UNIVERSAL_AVOID]);
  parts.push(`Avoid: ${avoid.join('; ')}.`);
  parts.push(`Client's original request (highest priority — follow it literally): """${opts.userPrompt.trim()}"""`);
  return parts.filter((p) => p && p.trim()).join('\n');
}

/** 플래너 없이 쓰는 템플릿(자동 보정 OFF 또는 플래너 실패). */
export function fallbackPrompt(userPrompt: string, style: StyleId, mode: ImageMode, aspect: Aspect): string {
  const preset = STYLE_PRESETS[style];
  const parts: string[] = [];
  if (mode === 'edit') {
    parts.push(`Edit the provided image as requested: """${userPrompt.trim()}"""`);
    parts.push('Keep the identity, composition, perspective, lighting and every region not mentioned exactly as in the original; make the edit seamless.');
    if (preset.direction) parts.push(`Style for the changed result: ${preset.direction}`);
  } else {
    parts.push(`Create ${aspect === 'landscape' ? 'a landscape' : aspect === 'portrait' ? 'a portrait' : 'a square'} image of: """${userPrompt.trim()}"""`);
    if (preset.direction) parts.push(`Style direction: ${preset.direction}`);
    if (preset.craft) parts.push(`Craft details: ${preset.craft}`);
    parts.push('If the request contains quoted text, render it exactly as written; otherwise include no text or watermarks.');
  }
  parts.push(`Quality direction: ${QUALITY_DIRECTION}`);
  parts.push(`Avoid: ${dedupe([...preset.avoid, ...UNIVERSAL_AVOID]).join('; ')}.`);
  return parts.join('\n');
}
