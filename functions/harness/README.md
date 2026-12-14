# 이미지 하네스 벤치마크

`npm run bench`는 **실서비스와 동일한 코드 경로**(`src/ai/imagePipeline.ts`)로 이미지를 만들고,
독립 심사로 **품질 점수**와 **일관성 점수**를 계산합니다. 목표는 둘 다 **90점 이상**입니다.

## 1. 준비

`functions/.secret.local`에 `OPENAI_API_KEY`를 넣습니다(에뮬레이터와 같은 파일, git 제외). 모델·한도 설정은 `functions/.env`에서 읽습니다. 그 밖의 준비물은 없습니다.

## 2. 실행

```powershell
cd functions
npm run bench                                   # 전체 16케이스 × 3샘플, 품질 게이트 ON
npm run bench -- --cases mascot-sticker,poster-korean-text --samples 4
npm run bench -- --no-gate                      # 게이트 OFF와 비교(하네스 효과 측정)
npm run bench -- --out harness/out/v2 --concurrency 3 --no-tuning
```

결과: `harness/out/<타임스탬프>/`
- `report.html` — 케이스별 결과 갤러리 + 점수
- `report.md` / `report.json` — 케이스별 점수, 이슈, 시도 횟수, 소요 시간
- `tuning-suggestions.md` — 반복 이슈를 분석한 프리셋/템플릿/파라미터 수정 제안

## 3. 점수 계산

| 점수 | 계산 |
|---|---|
| 품질 | 샘플마다 런타임과 같은 심사기(`reviewImage`)로 다시 채점한 종합 점수의 평균. 절대 루브릭: 90 = 흠 없는 전문가 쇼케이스 수준, 80 = 좋은 상업 품질, 75 = 무난한 스톡 이미지 |
| 일관성 | 생성: K장을 함께 보고 피사체·스타일·팔레트 일관성 채점 / 수정: 보존도(preservation) 평균 |

케이스 통과 = 품질 ≥ 90 **그리고** 일관성 ≥ 90.

## 4. 튜닝 루프

1. `npm run bench` → `report.html`에서 실패 케이스 확인
2. `tuning-suggestions.md`의 제안을 `src/ai/imagePrompt.ts`(STYLE_PRESETS, QUALITY_DIRECTION, PLANNER_INSTRUCTIONS)나 `.env` 파라미터에 반영
3. 실패 케이스만 `--cases`로 재실행 → 90+ 달성까지 반복
4. 전체 재실행으로 회귀 확인 후 배포

## 5. 비용 감각 (케이스당, 샘플 3장 기준)

이미지 생성 3~6회(게이트 재시도 포함) + 설계/심사 호출 약 7~10회.
전체 16케이스면 이미지 약 50~100장 분량이므로, 처음에는 `--cases`로 3~4개만 돌려 보세요.
