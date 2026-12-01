# skill-automatch 설계안 (v1.0)

> 상태: **확정.** 2026-12-01 LEE가 5장의 결정 5개(권고안)와 "설치된 원본 우선 사용" 변경을 승인했다. 측정 우선 원칙, 로드맵 순서, 공개 준비 사항(7~8장)도 LEE의 의견을 반영했다.
> 작성일: 2026-12-01. 근거 문서 확인일도 같다. Claude Code 문서는 자주 바뀌므로 구현 직전에 한 번 더 확인한다.
> 표기: ✅ 공식 문서로 확인 · 🧪 실험으로 확인(Claude Code v2.1.333, [phase0-experiments.md](phase0-experiments.md)) · ⚠️ 추측(문서에 없음, 실험으로 검증 필요) · ❓ 확인 실패
> v0.2 (같은 날): MVP 구현 스레드의 실험 결과를 반영. `/room` 처리 방식 변경(3장), caveman 라이선스 정정(2.10, 5.5), 화이트리스트 커밋 고정(5.4). LEE 질문에 따라 "이미 설치된 원본 우선 사용"으로 5.5 수정.
> v1.1 (같은 날): LEE의 범위 확장 요청에 따라 9장(기능 스킬 연결) 추가. LEE가 추천안 승인, 구현과 첫 측정 결과는 9.8.
> v1.0 (같은 날): LEE 승인. 측정 체계를 최우선으로 올림(4장), 구현 순서 조정(6장), 로드맵(7장)과 공개 준비(8장) 추가.

---

## 1. 요약

- 세션 첫 프롬프트를 **UserPromptSubmit 훅**에서 키워드 규칙으로 분류하고, 결과(카테고리 라벨, 선택 스킬 ID)만 `${CLAUDE_PLUGIN_DATA}/sessions/<session_id>.json`에 저장한다.
- 같은 훅이 **매 프롬프트마다** 선택된 스킬의 압축 규칙(합계 ≤300토큰)을 `additionalContext`로 주입한다. 압축(compaction) 뒤에도 다음 프롬프트에서 다시 들어가므로 규칙이 사라지지 않는다.
- 화이트리스트 원본(ponytail 등)이 이미 설치돼 있으면 그 원본을 쓰고, 없을 때만 우리 짧은 카드를 넣는다(5.5).
- `/room`, `/match`는 플러그인 스킬로 만들고 `disable-model-invocation: true`를 줘서, 설명문이 매 턴 컨텍스트를 차지하지 않게 한다.
- 훅은 어떤 경우에도 **exit 0**으로 끝낸다(실패 시 아무것도 출력하지 않음). exit 2만 프롬프트를 막기 때문에, 이것만 피하면 fail-open이 된다.
- 하나의 GitHub 저장소가 플러그인이자 마켓플레이스가 된다(`/plugin marketplace add <owner>/skill-automatch` → `/plugin install skill-automatch@skill-automatch`).

---

## 2. Phase 0: 확인한 사실

### 2.1 훅 입력 JSON (✅)

모든 이벤트 공통 필드: `session_id`, `prompt_id`(첫 입력 전에는 없음), `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, `scratchpad_dir`(v2.1.257+). command 훅은 stdin으로 받는다. [hooks#common-input-fields]

- **UserPromptSubmit**: 추가로 `prompt`(제출된 텍스트), 세션 이름이 있으면 `session_title`.
  - 붙여넣은 텍스트는 펼쳐진 상태로 오며 `<pasted_content id="…">` 줄로 감싸질 수 있다 → 분류기에서 이 블록을 빼고 본다.
  - `/room off` 같은 슬래시 명령은 **입력한 그대로** 온다(스킬 본문으로 펼쳐지지 않음). → 훅이 `/room`, `/match` 줄을 보면 분류를 건너뛰어야 한다. 🧪 `/room off now` 입력 시 UserPromptSubmit이 `prompt: "/room off now"`로 먼저 불리고, 이어서 UserPromptExpansion이 `command_name: "room"`, `command_args: "off now"`로 불리는 것을 확인.
  - ⚠️ **주의:** UserPromptSubmit은 사람이 친 프롬프트에만 오지 않는다. 세션 예약 작업(`/loop` 포함), 백그라운드 서브에이전트 보고, 다른 세션이 보낸 메시지에도 발생한다. 입력 JSON에 이를 구분하는 필드는 문서에 없다. → "첫 프롬프트"가 사람의 말이 아닐 수 있다. 대응은 5.3 참고.
- **SessionStart**: 추가로 `source`(`startup` | `resume` | `clear` | `compact` | `fork`), 선택적으로 `model`, `agent_type`, `session_title`. command와 mcp_tool 훅만 지원. 대화형 세션에선 백그라운드로 돌지만, Claude의 첫 응답은 훅이 끝날 때까지 기다린다.

### 2.2 컨텍스트 주입 출력 형식 (✅)

- exit 0 + **평문 stdout** → UserPromptSubmit/SessionStart에서는 그대로 Claude 컨텍스트에 들어간다.
- exit 0 + **JSON**(stdout에 JSON 객체 하나만):
  ```json
  {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": "..."}}
  ```
  system reminder로 감싸져 프롬프트 옆에 들어가고, 채팅 화면에는 보이지 않는다.
- `additionalContext`, `systemMessage`, 평문 stdout은 **각 10,000자 상한**. 넘으면 파일로 빼고 앞 2,000자 미리보기만 남는다. 우리 예산(300토큰)은 이보다 훨씬 작다.
- 주입 문자열 안의 `<system-reminder>` 태그는 이스케이프된다.
- `systemMessage`는 사용자에게 보이는 경고. `/room` 상태 알림 등에 쓸 수 있다.
- stdout에 JSON 말고 다른 글자가 섞이면(셸 프로필의 echo 등) JSON으로 읽히지 않는다 → exec form으로 실행해 셸을 거치지 않는다.

### 2.3 시간 제한과 실패 동작 (✅)

| 항목 | 내용 |
|---|---|
| 기본 timeout | command 훅 600초, 단 **UserPromptSubmit은 30초**로 낮춰짐. SessionEnd는 합계 1.5초 |
| timeout 도달 | 훅이 취소되고 출력(additionalContext 포함)은 버려진다. **프롬프트는 컨텍스트 없이 그대로 진행.** 화면에 timeout 알림이 남는다 |
| exit 0 | 성공. JSON 필드 적용 |
| exit 2 | UserPromptSubmit에서는 **프롬프트를 막는다** → 절대 쓰지 않음 |
| 그 외 exit, 실행 실패, 잘못된 JSON | non-blocking error, 프롬프트 진행 |
| `onFailure` | `"block"`으로 두면 실패 시 막음. **우리는 설정하지 않음**(기본이 진행) |
| 스크립트 누락 | 플러그인의 UserPromptSubmit 훅이 "No such file"로 exit 2 하면 non-blocking으로 취급 |

🧪 `timeout: 2` 훅이 8초 sleep하자 출력은 버려지고 프롬프트는 정상 진행됨. exit 1이면 stdout이 주입되지 않고 프롬프트는 진행됨.

→ **fail-open 구성 가능.** 설계: `timeout: 3`, 스크립트 전체를 try/catch로 감싸 예외 시 출력 없이 exit 0. 내부적으로 1초 넘게 걸리면 스스로 포기.

### 2.4 실행 방식과 크로스플랫폼 (✅)

- `args`를 쓰면 **exec form**: 셸 없이 실행, `${CLAUDE_PLUGIN_ROOT}`가 인자로 그대로 들어감. 문서 권장 예시가 정확히 `"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/x.js"]`이고, "node.exe는 실제 바이너리라 모든 플랫폼에서 동작"한다고 명시.
- Windows에서 exec form은 실제 `.exe`만 실행 가능(`.cmd`/`.bat` 불가). shell form은 Git Bash, 없으면 PowerShell.
- 훅 프로세스에 `CLAUDE_PLUGIN_ROOT`, `CLAUDE_PLUGIN_DATA`, `CLAUDE_PROJECT_DIR` 환경변수가 들어온다.
- `${CLAUDE_PLUGIN_DATA}` = `~/.claude/plugins/data/<id>/`, 플러그인 업데이트 후에도 유지, 마지막 설치 제거 시 삭제. `${CLAUDE_PLUGIN_ROOT}`는 업데이트 때 바뀌므로 상태 저장 금지.

### 2.5 세션 식별자 (일부 ✅, 일부 ⚠️)

- ✅ 모든 훅 입력에 `session_id`가 있다. 스킬 본문에서는 `${CLAUDE_SESSION_ID}`로 치환된다(🧪 실제 치환 확인).
- ⚠️ compaction 뒤 `session_id`가 유지되는지: SessionStart가 `source: "compact"`로 다시 오는 걸 보면 같은 세션으로 보이나 문서에 명시는 없다.
- ⚠️ `/clear`는 SessionEnd(`reason: clear`) 뒤 SessionStart(`source: clear`)가 오므로 **새 ID일 가능성이 높다** → 방이 초기화되는 게 자연스러워 문제없음.
- ⚠️ `--resume`/`--continue`는 같은 ID, `fork`는 새 ID로 추정. fork 시 부모 프로필을 이어받을지는 MVP에서 하지 않는다(새 방으로 분류).
- → 구현 첫 단계에서 실험 훅으로 각 경우의 `session_id`를 로그로 확인한다.

### 2.6 압축(compaction) 뒤 주입 규칙이 남는가 (✅ + 결론)

- 훅이 넣은 `additionalContext`는 대화 안의 system reminder일 뿐이라, 압축되면 요약 대상이 된다. 문서도 "압축은 세부 내용을 잃을 수 있다"며 **SessionStart `compact` 매처로 다시 주입**하라고 안내한다.
- 호출된 스킬은 압축 뒤 최근 호출분이 스킬당 5,000토큰, 합계 25,000토큰 안에서 다시 붙는다. 하지만 우리는 스킬을 "호출"하지 않고 훅으로 주입하므로 이 혜택이 없다.
- PreCompact 훅의 stdout은 압축 요약 지시로 쓰인다(10,000자 상한).
- **결론:** 매 UserPromptSubmit마다 다시 주입한다(F3 자체가 그렇게 설계됨). 그러면 압축 직후 첫 프롬프트에서 규칙이 복원된다. 추가로 SessionStart `compact`에서도 주입해 압축 직후 자동 진행 턴에도 규칙이 있게 한다(비용 미미).
- 비용: 매 턴 주입분은 입력 토큰에 계속 더해진다. 300토큰 × 턴 수. 이것이 주입 예산을 엄격히 둬야 하는 이유.

### 2.7 플러그인 구조와 마켓플레이스 (✅)

- 플러그인 루트: `.claude-plugin/plugin.json`(선택, `name`만 필수, kebab-case), `skills/<name>/SKILL.md`, `hooks/hooks.json`(최상위 `"hooks"` 키로 감싸야 로드됨), `scripts/` 자유.
- 루트의 `CLAUDE.md`는 로드되지 않는다. `bin/`이 있으면 claude.ai/Cowork에 설치되지 않는다 → `bin/` 쓰지 않음.
- 마켓플레이스: `.claude-plugin/marketplace.json`, 필수 `name`, `owner.name`, `plugins[]`. 플러그인 항목은 `name` + `source`. 같은 저장소면 `"source": "./"`.
- 외부 플러그인을 고정할 때 `github` 소스에 `sha`(40자 커밋 해시)를 줄 수 있다 → "커밋 해시 고정" 원칙을 마켓플레이스 수준에서 지원.
- 이름 규칙: 플러그인 이름이 `claude-`, `anthropic-`, `cc-plugin-`로 시작하거나 `claude`, `anthropic`을 단어로 포함하면 validate 에러/경고. 마켓플레이스 예약 이름 목록 있음. **`skill-automatch`는 모두 통과.**
- 검증 도구: `claude plugin validate <path>`.

### 2.8 스킬 frontmatter (✅)

| 필드 | 현재 동작 | skill-automatch에서 |
|---|---|---|
| `disable-model-invocation: true` | Claude가 스스로 호출 못 함. **설명문도 컨텍스트에 안 들어감.** 서브에이전트 프리로드 제외 | `/room`, `/match`에 사용 → 상시 토큰 0 |
| `user-invocable: false` | `/` 메뉴에서 숨김, 사용자가 `/name`으로 못 부름. 설명문은 컨텍스트에 들어감 | 사용 안 함 |
| `model` | **사용자가 `/name`으로 실행한 턴에만** 모델 변경. Claude가 호출하면 세션 모델 유지. `context: fork`와 함께면 포크 서브에이전트의 모델 | F5 설계 메모로만 |
| `context: fork` | 새 서브에이전트에서 실행, **대화 기록을 못 봄**. 기본 백그라운드(`background: false`로 대기) | `/match`는 대화 맥락이 필요하므로 **사용 안 함** |

기타: `description`+`when_to_use`는 목록에서 1,536자로 잘림. 모르는 필드는 오류 없이 무시. 스킬 `hooks` 필드는 호출된 뒤에야 등록되므로 F3에 못 씀.

### 2.9 스킬 name 규칙 (✅, 출처가 둘)

- Agent Skills 규격(Claude API/claude.ai 업로드): `name` **최대 64자, 소문자·숫자·하이픈만, XML 태그 불가, 예약어 `anthropic`·`claude` 불가.** `description` 비어 있으면 안 되고 최대 1,024자. [platform best-practices]
- Claude Code 자체는 더 느슨하다(제어문자, `<>`, 이상한 공백 등만 거부). 그리고 규격 밖 필드(`disable-model-invocation` 등)는 claude.ai 업로드 시 하드 에러.
- **방침:** 더 엄격한 규격 쪽 이름 규칙을 따른다(`room`, `match`). description은 1,024자 이하. 우리 스킬은 Claude Code 전용 필드를 쓰므로 claude.ai 업로드 대상이 아님을 README에 적는다.

### 2.10 HANDOFF 2장 사전 조사와 다른 점

- ponytail(MIT): 현재 README는 "v5, 비용 −26%, 토큰 −45%"를 주장한다(제작자 자체 벤치마크, 39개 작업). HANDOFF의 −20%/제3자 −10%와 수치가 다르다. Claude Code용은 Node 훅으로 동작하고 `node`가 PATH에 있어야 한다. 🧪 훅 구성(`hooks/claude-codex-hooks.json`): SessionStart(`startup|resume|clear|compact`), SubagentStart, UserPromptSubmit.
- caveman: **Apache-2.0 (3.0.0부터)**. 이전 MIT 부분은 `LICENSE-MIT`로 남아 있다. "Caveman" 이름과 로고는 상표(`TRADEMARKS.md`)라 우리 카드 이름에 쓸 수 없고 "caveman에서 영감" 같은 서술만 가능하다. 🧪 저장소 HEAD 기준 확인. (v0.1의 "MIT"는 오래된 메타데이터 기준이라 틀렸다.) README상 `/caveman`이나 "caveman mode" 같은 말로 켜는 방식이고, 출력 토큰만 줄인다(평균 −65%, Tessl 측정). ❓ "턴당 1~1.5k 입력 토큰" 수치는 확인하지 못했다.
- 두 프로젝트 모두 자체 마켓플레이스로 Claude Code 플러그인을 배포한다(`ponytail@ponytail`, `caveman@caveman`).

---

## 3. 아키텍처

```
skill-automatch/
├── .claude-plugin/
│   ├── plugin.json           # name: skill-automatch, license: MIT
│   └── marketplace.json      # name: skill-automatch, plugins: [{name, source: "./"}]
├── hooks/hooks.json          # UserPromptSubmit + SessionStart(compact)
├── scripts/
│   ├── on-prompt.js          # 분류 + 주입 (fail-open)
│   ├── on-compact.js         # 압축 직후 재주입
│   ├── classify.js           # 키워드 규칙 (순수 함수, 테스트 대상)
│   └── profile.js            # 세션 프로필 읽기/쓰기
├── skills/
│   ├── room/SKILL.md         # /skill-automatch:room — 상태/변경/끄기
│   └── match/SKILL.md        # /skill-automatch:match — 설치 스킬 매칭 + 외부 추천
├── rules/                    # 화이트리스트 규칙 카드 (각 ≤150토큰)
├── whitelist.json            # 카테고리 → 규칙 카드, 원본 저장소 + 커밋 해시
├── test/                     # 분류기 단위 테스트, 샘플 JSON 스모크 테스트
└── bench/                    # 적용/미적용 비교 측정 스크립트
```

hooks.json 예시:
```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{
      "type": "command", "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/on-prompt.js"], "timeout": 3
    }]}],
    "SessionStart": [{ "matcher": "compact", "hooks": [{
      "type": "command", "command": "node",
      "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/on-compact.js"], "timeout": 3
    }]}]
  }
}
```

on-prompt.js 흐름:
1. stdin JSON 파싱. 실패하면 출력 없이 exit 0.
2. `prompt`가 `/room` 또는 `/match`로 시작하면 분류를 건너뛰고 기존 규칙만 주입.
3. 프로필이 없거나 `status: pending`이면 분류(5.3 규칙). 프로필에는 `{category, skills, status, turns_seen, updated_at}`만 저장. **프롬프트 원문은 저장하지 않음.**
4. 프로필의 스킬이 있고 `off`가 아니면 규칙 카드를 합쳐 예산(기본 300토큰, 문자 수 ÷ 4로 근사) 안으로 자르고 `additionalContext`로 출력.
5. 전체를 try/catch로 감싸고 항상 exit 0.

**`/room`, `/match` 처리 (v0.2 변경):** 명령 자체도 UserPromptSubmit 훅이 처리한다. 훅이 `prompt`가 `/room ...`으로 시작하는 걸 보면 인자에 따라 프로필을 읽거나 바꾸고, 결과를 `ROOM-STATUS: ...` 줄로 `additionalContext`에 넣는다. 스킬 본문은 "컨텍스트의 ROOM-STATUS 줄만 그대로 답하라"는 한 줄뿐이다. `/match`도 같은 방식.
- 이유: 🧪 스킬의 `` !`node ...` `` 동적 주입 방식은 `allowed-tools`를 줘도 실행마다 권한 승인이 필요했다(`-p`에서는 "This command requires approval"로 실패). 훅 방식은 권한 창 없이 동작했고 세션 ID와 인자도 정확히 전달됐다.

오래된 프로필 정리: SessionEnd 예산이 1.5초라 거기에 기대지 않고, on-prompt.js가 가끔(예: 1/50 확률) 30일 지난 파일을 지운다.

---

## 4. 측정 체계 (최우선)

효율 스킬은 실제로 효율적이라는 걸 보여줘야 의미가 있다. 광고 수치와 실측이 크게 다를 수 있다. 예를 들어 ponytail은 코드 −54%, 비용 −20%를 내세웠지만 JetBrains 실측은 코드 −15%, 비용 −10.3%였다(LEE 제공 출처). 그래서 측정 체계를 기능보다 먼저 갖추고, README의 모든 수치는 여기서만 나온다.

**방법: 짝지은 실행(paired runs)**
- 같은 작업을 조건만 바꿔 돌린다. 조건은 세 가지다. ① skill-automatch 끔 ② skill-automatch 켬(우리 카드) ③ 원본 설치(가능한 스킬만).
- 모델, 작업 폴더 초기 상태, 프롬프트는 고정한다. 조건마다 3회 이상 반복하고, 실행 순서는 섞는다. 결과는 중앙값과 범위로 보고한다.
- 작업은 5개로 카테고리에 나눠 고른다. 코딩 2, 데이터 1, 리서치 1, 문서 작성 1이다. 문서 작성 작업은 "주입하지 않아서 손해가 없는지"를 확인하는 대조군이다.
- 실행은 `claude -p --plugin-dir <path> --output-format json`으로 한다. 🧪 신뢰되지 않은 폴더에서는 프로젝트 `.claude/settings.json`의 훅이 무시됐기 때문이다.

**지표**
| 지표 | 얻는 곳 |
|---|---|
| 입력·출력·캐시 토큰, 비용 | ⚠️ `--output-format json` 결과의 usage와 비용 필드. 없으면 transcript JSONL의 usage를 합산한다. 구현 때 확인 |
| 코드량 | 작업 후 `git diff --numstat`의 추가·삭제 줄 수 |
| 품질 | 작업마다 합격 기준 스크립트(테스트 통과 여부)를 둔다. 품질이 떨어지면 토큰을 아껴도 실패로 본다 |
| 시간 | 실행 시간 |

**원칙**
- README에는 직접 측정한 값만, 측정 방법·반복 횟수·모델·날짜와 함께 적는다. 다른 프로젝트의 광고 수치는 쓰지 않는다.
- 원시 결과(JSON)는 `bench/results/`에 남긴다. 프롬프트 원문 외에 개인 경로나 세션 로그 원본은 커밋하지 않는다(8장).
- ⚠️ 비용 추정: 5작업 × 3조건 × 3회 = 최대 45회 실행. 모델 단가에 따라 비용이 생기므로 처음엔 작은 모델로 한 번 돌려 파이프라인을 확인한다.

---

## 5. 결정 사항 (2026-12-01 LEE 승인)

| # | 항목 | 확정 내용 |
|---|---|---|
| 1 | 구현 언어 | Node, 표준 모듈만 |
| 2 | F1 분류 | 키워드 규칙(가중치 점수). 분류기는 교체 가능한 인터페이스로 둔다 |
| 3 | 모호한 첫 메시지 | `general`(주입 없음)로 두고, 3번째 프롬프트까지 재분류한 뒤 고정 |
| 4 | 화이트리스트 | coding·data: 최소 코드, research: 간결 응답, writing·general: 없음 |
| 5 | 원문 포함 | 포함하지 않음. 설치된 원본 우선, 없으면 우리 카드. 설치 안내는 미설치 스킬만 `/room`·`/match`에서 |

아래는 각 결정의 선택지와 근거다.

### 5.1 구현 언어: Python vs Node — **확정: Node (표준 모듈만, 의존성 0)**

| | Node | Python |
|---|---|---|
| Windows 실행 | 문서가 `node` + exec form을 크로스플랫폼 예시로 명시 | `python3`가 없거나, `python`이 Microsoft Store 별칭 스텁일 수 있음 ⚠️ |
| 선례 | ponytail이 Node 훅 사용 | 일부 라우터 프로젝트 |
| 시작 속도 | 빠름(수십 ms) | 비슷 |
| 테스트 | `node --test` 내장 | `unittest` 내장 |

단점: ⚠️ Claude Code 네이티브 설치본을 쓰는 사람은 Node가 없을 수 있다. README에 "Node 18+ 필요"를 적고, Node가 없으면 훅이 실행 실패 → non-blocking이므로 프롬프트는 막히지 않는다(fail-open 유지).

### 5.2 F1 분류 방식 — **확정: 키워드 규칙(가중치 점수)**

| 방식 | 장점 | 단점 |
|---|---|---|
| **키워드 규칙** | 즉시(ms), 오프라인, 결정적, 테스트 쉬움. HANDOFF 6장 MVP와 일치 | 표현이 다양하면 놓침. 한/영 키워드 사전 관리 필요 |
| 로컬 임베딩 | 의미 기반 | 모델 파일·의존성 무거움. 4장 "가벼움" 원칙과 충돌 |
| 소형 모델 호출 (`type: "prompt"` 훅 등) | 정확도 높음 | 매 세션 추가 API 비용·지연, 30초 timeout, 키 관리. 효율 도구가 비용을 늘리는 모순 |

설계: 카테고리별 한/영 키워드와 가중치, 코드블록·파일 확장자·스택트레이스 같은 신호 가산. 최고점이 임계값 미만이거나 1·2위 차이가 작으면 "모호". 분류기는 인터페이스로 분리해 로드맵에서 교체 가능하게.

### 5.3 첫 메시지가 짧거나 모호할 때 — **확정: 일단 `general`(주입 없음) + 3번째 프롬프트까지 재시도 후 고정**

| 선택지 | 내용 |
|---|---|
| A. 즉시 `general` 고정 | 가장 단순. "안녕" 같은 첫 메시지면 방 전체가 무효 |
| B. 보류 후 2~3번째에서 분류 | 정확하지만 보류 중엔 아무것도 적용 안 됨 |
| **C. 혼합(확정)** | 모호하면 `general`, `status: pending`. 2·3번째 프롬프트에서 다시 분류하고 확신이 생기면 확정. 3번째까지 모호하면 `general`로 고정 |

C는 B와 효과가 같으면서 상태가 항상 정의돼 있다. 또한 2.1의 문제(첫 UserPromptSubmit이 예약 작업·서브에이전트 보고일 수 있음)도 완화한다. 7장의 "대화 중 목적 변화 감지"와는 다르다: 한 번 확정되면 바꾸지 않는다. `general` 카테고리에 스킬을 붙일지는 5.4에서.

### 5.4 초기 화이트리스트와 카테고리 매핑 — **확정: 아래 표 (카드 문구는 구현 때 작성)**

| 카테고리 | 규칙 카드 | 근거 |
|---|---|---|
| `coding` | 최소 코드 (ponytail 계열: 요청 범위만 수정, 불필요한 추상화·주석·재작성 금지) | 코드량·토큰 절감의 핵심 |
| `data` | 최소 코드 + 결과 우선 출력 (설명은 요청 시) | 분석 코드도 짧게 |
| `research` | 간결 응답 (caveman-lite 계열: 서론·반복·맺음말 생략, 문장은 유지) | 출력 토큰 절감 |
| `writing` | **없음** | 간결화 규칙은 장문 작성과 충돌(7장 충돌표 이슈) |
| `general` | **없음** | 오적용 위험보다 무적용이 낫다 |

- 카드는 각 ≤150토큰, 세션당 최대 2장, 합계 ≤300토큰.
- caveman 원형(원시인 말투)은 결과물 품질·가독성 위험이 있어 상시 적용 대상에서 제외하고, "간결 응답" 수준만 채택한다. 카드 이름에 "caveman"은 쓰지 않는다(상표).
- 원본 저장소와 커밋 해시는 `whitelist.json`에 기록. 🧪 2026-12-01 HEAD: ponytail `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`, caveman `41d4d9afb04a62a4ced3285326998b44895493b1`.

### 5.5 원문 포함(vendoring) vs 설치 안내 — **확정: 원문은 포함하지 않는다. 이미 설치된 원본이 있으면 그걸 쓰고, 없을 때만 우리 짧은 카드를 쓴다. 설치 안내는 설치 안 된 것만, `/room`·`/match`에서만 보여준다.**

**라이선스:** ponytail은 **MIT**, caveman은 **Apache-2.0**(3.0.0부터, 이름은 상표). 둘 다 고지 요건을 지키면 포함 자체는 가능하다. Apache-2.0은 라이선스 전문, 변경 사실 표시, NOTICE 파일이 있으면 그 내용 유지가 추가로 필요하다.

**원문을 포함하지 않는 이유**
1. 원문이 길다(ponytail SKILL.md 3,496바이트 ≈ 900토큰, caveman 4,678바이트). 그대로는 300토큰 예산을 넘으니 어차피 압축해야 한다.
2. 원본 업데이트를 따라가는 유지보수 부담과 보안 재심사 부담.

**화이트리스트 스킬별 동작 (v0.2, LEE 질문 반영)**

세션이 분류되면 화이트리스트 스킬마다 설치 여부를 보고 셋 중 하나로 처리한다.

| 상태 | skill-automatch가 하는 일 | 사용자가 할 일 |
|---|---|---|
| **원본이 상시 적용형으로 설치됨** (예: ponytail 플러그인. 자체 훅으로 모든 세션에 규칙을 넣음) | 아무것도 주입하지 않는다(이중 주입 방지). `/room`에 "ponytail: 설치됨, 원본이 직접 적용 중"으로 표시 | 없음 |
| **원본이 호출형으로 설치됨** (예: caveman. `/caveman`이나 "caveman mode"로 켬) | 우리 카드 대신 "이 세션에서는 `<스킬>` 스킬을 사용하라"는 한 줄 지시만 주입한다. Claude가 그 스킬을 스스로 불러 원문 전체를 쓴다 | 없음. `/`를 칠 필요 없음 |
| **설치 안 됨** | 우리가 쓴 짧은 규칙 카드(≤150토큰)를 주입한다 | 없음. 원본 전체 기능을 원하면 `/room`·`/match`에 나오는 설치 명령을 직접 실행 |

- 설치 안내는 **설치 안 된 스킬만**, **`/room`과 `/match` 결과에만** 나온다. 세션마다 자동으로 띄우지 않는다. 자동 설치는 하지 않는다(4장 원칙).
- 원본이 있으면 바로 `/caveman`처럼 직접 써도 된다. skill-automatch의 차이는 **방 목적에 맞을 때만, `/` 없이** 켜 준다는 점이다.

**주의할 점**
- ⚠️ **설치 감지 방법은 미검증.** 후보: 설치된 플러그인 목록(`~/.claude/plugins/` 아래 파일)과 `settings.json`의 `enabledPlugins`, 스킬 폴더(`~/.claude/skills/<name>/`, `<project>/.claude/skills/<name>/`). 정확한 파일 경로와 형식은 구현 첫 단계 실험에서 확인한다. 감지가 실패하면 "설치 안 됨"으로 취급해 우리 카드를 쓴다(안전한 쪽).
- ⚠️ **호출형 원본은 지시로 부르는 게 확실한지 미검증.** HANDOFF 2장처럼 설명문만으로는 자동 발동이 거의 안 된다. 그러나 매 턴 "이 스킬을 써라"라고 명시하는 것은 다르다. 실험으로 발동률을 확인하고, 낮으면 우리 카드로 되돌린다.
- **상시 적용형 원본은 방 목적과 무관하게 모든 세션에 켜져 있다.** 예를 들어 ponytail이 설치돼 있으면 문서 작성 방에도 적용된다. skill-automatch가 다른 플러그인을 세션별로 끌 수 있는지는 문서에서 찾지 못했다(❓). MVP에서는 `/room`에 "원본이 모든 세션에 적용 중"이라고 알려주기만 한다.
- 호출형 원본을 쓰면 원문 전체(약 1~1.2k토큰)가 한 번 들어온다. 우리 카드(≤150토큰, 매 턴)보다 첫 턴 비용은 크다. 측정 스크립트로 둘을 비교한다.

**출처 표기:** 우리 카드는 우리 말로 새로 쓴 요약(MIT, 우리 저작)이다. README와 `THIRD_PARTY_NOTICES`에 "영감을 받은 프로젝트"로 적고, 카드 이름에 "caveman"은 쓰지 않는다.

**대안:** 원문 일부를 그대로 인용하고 싶다면 가능하다. 그 경우 `THIRD_PARTY_NOTICES`에 ponytail의 MIT 고지, caveman의 Apache-2.0 전문과 NOTICE 요건을 넣는다.

---

## 6. 구현 순서

측정을 앞당겼다. 주입이 동작하는 즉시 측정 파이프라인을 붙여, 이후 기능은 측정하면서 만든다.

1. 남은 실험: `session_id`가 compact/clear/resume/fork에서 어떻게 바뀌는지, UserPromptSubmit이 비사용자 턴에서 무엇을 받는지, 설치된 플러그인·스킬을 어떤 파일로 감지하는지, "이 스킬을 써라" 지시로 호출형 원본이 실제로 불리는지 확인 → 2.5, 2.1, 5.5의 ⚠️ 해소 (입력 필드, 타임아웃, exit 1, 슬래시 명령 처리는 🧪 확인 완료)
2. 분류기 + 단위 테스트
3. 프로필 저장 + 주입 훅 + 스모크 테스트(샘플 JSON)
4. **측정 스크립트(4장)와 첫 측정**
5. `/room`, `/match` (훅에서 처리)
6. `claude plugin validate` 통과, 8장 공개 전 점검

GitHub 저장소는 아직 프로젝트에 연결돼 있지 않다. 공개 전에 연결이 필요하다.

---

## 7. 로드맵 (MVP에서는 만들지 않음, 중요한 순서)

LEE가 정한 우선순위다. MVP는 이 순서로 확장할 수 있게 자리만 만들어 둔다.

1. **효과 측정** — MVP에 포함(4장). 이후 버전마다 같은 작업 세트로 다시 측정한다.
2. **분류 정확도** — 키워드 규칙 → 로컬 임베딩 → 소형 모델 순으로 올린다. 대화 도중 목적이 바뀌면 감지해 다시 분류한다. MVP 준비: 분류기를 `classify(text) → {category, score}` 인터페이스로 분리하고, 측정 세트에 분류 정답 라벨을 붙여 정확도도 잰다.
3. **사용 기록 학습과 충돌표** — `/match`에서 추천을 받았는지 거절했는지 쌓아 카테고리별 추천 가중치를 조정한다. 기록에는 카테고리, 스킬 ID, 수락/거절만 남기고 프롬프트 원문은 남기지 않는다. 충돌표는 스킬끼리, 또는 스킬과 카테고리가 부딪히는 경우를 정리한다(예: 답변을 짧게 만드는 간결 응답 규칙과 장문 문서 작성). MVP 준비: `whitelist.json` 항목에 `conflicts_with` 필드 자리를 둔다. MVP에서는 writing에 규칙을 넣지 않는 것으로 이 충돌을 피한다.
4. **화이트리스트 자동 심사** — 원본이 업데이트될 때마다 보안 스캔, 라이선스 확인, 품질 점수(4장 측정 재실행)를 다시 하고 새 커밋 해시로 고정한다.
5. **기능 확장** — 모델 라우팅(F5: 싼 모델로 먼저 시도, 실패하면 상위 모델), Codex 지원, claude.ai용 프로젝트 지침 생성기. 참고: 스킬 `model` 필드는 사용자가 `/name`으로 실행한 턴에만 적용된다(2.8).

---

## 8. GitHub 공개 준비

> 법적인 부분은 일반적인 정보이며 법률 자문이 아니다.

**라이선스와 출처**
- 저장소 루트에 `LICENSE`(MIT)를 둔다. LICENSE가 없으면 다른 사람이 법적으로 코드를 쓸 수 없다.
- `THIRD_PARTY_NOTICES`: 영감을 받은 프로젝트(ponytail MIT, caveman Apache-2.0)를 적는다. 원문을 한 줄이라도 가져오면 원래 저작권 고지를 함께 넣는다(Apache-2.0은 전문과 NOTICE 요건까지).
- LLM이 기존 저장소 코드를 거의 그대로 재현할 수 있다. 공개 전에 훅 스크립트와 규칙 카드를 ponytail, caveman, 2장 참고 라우터 저장소와 비교해 본다.

**사람의 기여 기록**
- Anthropic 약관상 출력물에 대한 Anthropic의 권리는 사용자에게 넘어오지만, 저작권 보호 범위는 별개다. 한국 실무에서는 AI 산출물 자체는 저작물로 인정하지 않고 사람의 창작적 기여가 필요하다(LEE 제공 정보).
- 그래서 설계 판단, 수정, 검증을 기록으로 남긴다. 이 문서의 5장 결정 기록, 단계별 작은 커밋, 측정 결과가 그 기록이다.
- AI 사용은 숨기지 않는다. 커밋의 공동 작성자 표기를 유지하고, README에 "구현은 AI로 했고, 설계 판단과 검증은 LEE가 했다"고 적는다.

**이름**
- 저장소, 플러그인, 마켓플레이스, 스킬 이름에 `claude`, `anthropic`을 쓰지 않는다(2.7, 2.9). 공식 제품처럼 보이는 표현도 쓰지 않는다. `skill-automatch`, `room`, `match`는 규칙을 통과한다.
- 규칙 카드 이름에 "caveman"을 쓰지 않는다(상표).

**보안 (우리가 책임지는 부분)**
- 이 플러그인은 설치한 사람의 컴퓨터에서 매 메시지마다 훅 코드를 실행한다. 그래서 훅은 표준 모듈만 쓰고, 네트워크 호출·`eval`·외부 명령 실행을 하지 않는다. 읽고 쓰는 곳은 `${CLAUDE_PLUGIN_DATA}`뿐이다.
- 외부 스킬은 추천만 하고 설치하지 않는다. `/match`의 외부 후보에는 "미검증" 표시와 출처 저장소를 함께 보여준다.
- 방치된 GitHub 저장소를 가로채 그 안의 스킬을 악용하는 공격이 보고됐다(LEE 제공 arXiv 출처). 그래서 화이트리스트와 설치 안내는 브랜치가 아니라 커밋 해시로 고정한다(5.4).
- 공개 전 점검: `.env`, API 키, 개인 경로, 세션 프로필, 측정 로그 원본이 커밋되지 않았는지 시크릿 스캔과 `git log` 전체로 확인한다. 세션 프로필은 저장소 밖(`${CLAUDE_PLUGIN_DATA}`)에 저장되고, `bench/`의 원시 로그는 `.gitignore`에 넣는다.

**README**
- 설치 방법, 동작 방식, 측정 결과(4장 방법 포함), 한계를 쓴다.
- 측정하지 않은 수치는 쓰지 않는다. 가장 흔하면서 신뢰를 크게 깎는 실수다.

---

## 9. v2: 작업에 맞는 기능 스킬 연결 (LEE 승인, 구현됨)

> 2026-12-01 LEE 요청: 토큰 절약만이 아니라, 작업 자체를 더 잘하게 해 주는 스킬을 연결하고 싶다. 예) 유튜브 영상 요약 → 영상 자막을 읽는 스킬, PPT 제작 → AI 티 안 나는 전문 디자인 스킬.
> 이 장은 제안이다. 9.6의 결정 5개는 LEE 답을 받기 전까지 확정이 아니다.

### 9.1 무엇이 달라지나

| | 효율 스킬 (v1, 구현됨) | 기능 스킬 (v2, 제안) |
|---|---|---|
| 목적 | 토큰·비용·코드량 절감 | 작업 품질·가능 여부 향상 (영상 읽기, PPT 디자인, 문서 생성 등) |
| 단위 | 방(세션) 전체, 첫 1~3개 메시지로 고정 | **작업(프롬프트) 단위.** 코딩 방에서도 중간에 "이 영상 요약해줘"가 나올 수 있다 |
| 적용 방식 | 규칙 카드를 hook으로 주입 | 스킬 원문은 길고 스크립트가 딸려 있어 카드로 대체할 수 없다. **설치된 스킬을 부르게 하거나, 설치를 추천**한다 |
| 위험 | 텍스트 규칙뿐이라 낮음 | 스크립트 실행, 외부 API 호출, API 키, 프로그램 설치가 따라온다. 보안 심사가 훨씬 중요하다 |

### 9.2 동작 설계

1. **작업 의도 감지 (매 프롬프트, 규칙 기반).** 방 분류와 별개로, 프롬프트마다 "기능 의도"를 찾는다. URL과 키워드가 강한 신호다. 예) `youtube.com`/`youtu.be` 링크 + 요약·정리 → `video-transcript`, "PPT/슬라이드/발표자료" → `slides`. 확신이 없으면 아무것도 안 한다.
2. **카탈로그 조회.** `capabilities.json`에 의도별 후보 스킬을 둔다. 항목마다 저장소, **커밋 해시**, 라이선스, 설치 명령, 필요 조건(외부 프로그램·API 키·네트워크), 심사 결과를 적는다.
3. **설치 상태에 따라 처리** (v1의 설치 감지 코드를 그대로 쓴다)
   - **설치됨 + 카탈로그에 있음:** 그 프롬프트에만 한 줄(≈25토큰)을 주입한다. "이 작업에는 설치된 `pptx` 스킬을 쓰라." HANDOFF 2장처럼 설명문만으로는 스킬이 잘 안 불리므로, 이 한 줄이 v2의 핵심 가치다(9.5에서 측정).
   - **설치 안 됨:** 모델 컨텍스트에는 아무것도 넣지 않고, **사용자에게만 보이는 알림**(`systemMessage`)으로 "이 작업에는 ○○ 스킬이 도움이 됩니다. 설치: `<명령>` (검토한 커밋 abc123)"을 세션당 의도별 한 번만 보여준다. 설치는 하지 않는다. ⚠️ UserPromptSubmit의 `systemMessage`가 사용자 화면에 어떻게 보이는지는 실험으로 확인한다.
   - **설치됐지만 카탈로그에 없음:** 자동으로는 아무것도 안 한다. `/match`로 찾으면 쓸 수 있다(v1 기능).
4. `/room`에 이번 세션에서 감지된 기능 의도와 추천 내역을 보여준다. `/room cap off`로 기능 추천만 끌 수 있게 한다.

### 9.3 카탈로그 후보 조사 (2026-12-01, 예시)

| 의도 | 후보 | 라이선스 | 커밋 | 심사 메모 |
|---|---|---|---|---|
| 문서: PPT / Word / Excel / PDF | `anthropics/skills`의 `pptx`, `docx`, `xlsx`, `pdf` (플러그인 `document-skills`) | Apache-2.0 | `e4bb5d9` | 공식 예제 저장소. 파이썬 스크립트 포함(로컬 실행). 위험 낮음 |
| 디자인: 웹·UI | `anthropics/skills`의 `frontend-design`, `theme-factory`, `canvas-design` | Apache-2.0 | `e4bb5d9` | 텍스트 지침 위주. "AI 티 안 나는 디자인"에 직접 대응 |
| 영상: 유튜브 자막 | `michalparkola/tapestry-skills`의 `youtube-transcript` | MIT | `80e1dc5` | `yt-dlp`로 자막을 받는다. yt-dlp가 없으면 **스스로 설치를 시도**하라고 적혀 있음 → 그 부분은 사용자 확인 필요. 외부 서비스로 데이터 전송 없음 |
| 영상: 유튜브 자막 (대안) | `artemchuikin/youtube-skills` | MIT | `46e4b57` | **상용 API(transcriptout.com)로 요청을 보내고 API 키가 필요**, 링크에 추적 파라미터. 기능은 되지만 화이트리스트 기준(외부 전송 없음)에는 안 맞음 → 제외 권고 |
| PPT 디자인 (커뮤니티) | `alchaincyf/huashu-design`, `sunchaokun/PPT-Design-Skill`, `Gabberflast/academic-pptx-skill` 등 | MIT | - | 스타가 많지만 아직 내용 미검토. 측정으로 공식 `pptx`보다 나은지 확인한 뒤에만 추가 |

조사로 확인된 점: 같은 "유튜브 요약"이라도 로컬 도구 방식(yt-dlp)과 외부 유료 API 방식이 섞여 있다. **자동 검색 결과를 그대로 추천하면 안 되고, 사람이 심사한 카탈로그가 필요하다.**

### 9.4 심사 기준 (카탈로그에 넣는 조건)

- 라이선스가 명확하다(MIT, Apache-2.0 등). 없으면 제외.
- 실행하는 스크립트와 설치 명령을 사람이 읽었다. 스스로 패키지를 설치하거나 `sudo`를 쓰는 지시는 "사용자 확인 후"로만 허용하고 알림에 표시한다.
- 외부 네트워크 전송과 API 키 요구를 표시한다. 사용자 데이터를 제3자 서비스로 보내는 스킬은 기본 카탈로그에서 제외하고 `/match` 결과에서만 "외부 전송" 표시와 함께 보여준다.
- 커밋 해시로 고정한다. 업데이트되면 다시 심사한다(7장 로드맵 4번).
- 9.5 측정에서 "스킬 없음"보다 품질이 나아야 한다.

### 9.5 품질 측정 (기능 스킬은 토큰이 아니라 결과물로 잰다)

| 지표 | 방법 |
|---|---|
| 작업 성공 여부 | 기계로 확인할 수 있는 것: 유튜브 요약이 실제 자막 내용을 담았는가(영상의 고유 문장·숫자 포함 여부), .pptx 파일이 생성되고 열리는가, 슬라이드 수·텍스트 넘침 |
| 스킬 호출률 | 세션 로그에서 Skill 도구 호출을 센다. 조건: ① 스킬 미설치 ② 설치만(설명문에 의존) ③ 설치 + skill-automatch 한 줄 지시. HANDOFF 2장의 "설명문만으로는 0/10 발동"을 우리 환경에서 직접 확인하는 실험이기도 하다 |
| 결과물 품질 (주관적) | PPT·디자인은 **블라인드 짝 비교**: 같은 요청의 두 결과(스킬 있음/없음)를 순서를 섞어 보여주고 더 나은 쪽을 고른다. 1차는 LLM 심사(채점 기준표 고정), LEE가 일부를 직접 검수해 LLM 심사와 일치하는지 확인 |
| 비용·시간 | v1과 같은 방식으로 함께 기록(기능 스킬은 비용이 늘 수 있음, 그 대가로 품질이 얼마나 오르는지 보고) |

### 9.6 결정 필요 (LEE에게)

1. **설치된 기능 스킬에 "이 스킬을 쓰라"는 한 줄을 자동으로 넣을지** — 권고: 넣는다(카탈로그 심사를 통과한 스킬만, 해당 프롬프트에만).
2. **설치 안 된 스킬 추천 방식** — 권고: 사용자에게만 보이는 알림으로 세션당 의도별 1회. 대안은 `/room`·`/match`에서만 보여주기(더 조용함).
3. **카탈로그 출처** — 권고: 사람이 심사한 작은 카탈로그(처음엔 공식 `anthropics/skills` 위주) + 유튜브 자막 1개. 자동 검색(`npx skills find`)은 `/match`에서 "미검증"으로만.
4. **첫 버전에 넣을 의도** — 권고 5개: 유튜브 영상 요약, PPT, Word·PDF 문서, Excel·표, 웹·UI 디자인. 더 넣고 싶은 작업이 있으면 알려주기.
5. **주관적 품질 심사** — 권고: LLM 블라인드 짝 비교 + LEE 일부 검수. 대안은 LEE가 전부 직접 비교(정확하지만 시간이 듦).

### 9.7 구현 순서 (승인 후)

1. 실험: `systemMessage` 표시 방식, "이 스킬을 쓰라" 한 줄이 실제 호출률을 올리는지(소규모)
2. `capabilities.json` + 의도 감지 규칙 + 단위 테스트
3. hook에 연결(효율 규칙과 합쳐 주입 예산 300토큰 안에서)
4. 품질 측정 작업 추가: 유튜브 요약 1개, PPT 1개, 문서 1개 + 호출률 3조건
5. 측정 → 결과로 카탈로그 확정 → README 갱신

### 9.8 구현과 첫 측정 결과 (2026-12-01)

- LEE가 9.6 추천안을 그대로 승인했고, 그대로 구현했다(`capabilities.json`, `scripts/lib/intents.js`, `/room cap on|off`).
- 🧪 `systemMessage`는 사용자에게만 보이고 모델은 못 본다. PPT 스킬은 지시 없이도 9/9 호출된다. 웹 디자인(`frontend-design`)은 지시 없이 1/4(측정에서는 0/5), 지시가 있으면 4/4(측정 5/5).
- 측정(sonnet, 5회): 한 줄 지시로 스킬 사용률은 0/5 → 5/5가 됐지만, LLM 블라인드 심사에서 결과물이 더 낫다는 근거는 나오지 않았다(router가 각 비교에서 2/5 승). 스킬을 쓰지도 않은 `skill` 조건이 `none`을 4:1로 이긴 것으로 보아 5회 표본의 심사 결과는 잡음에 가깝다. 다음 단계는 LEE의 블라인드 검수(`web-design-blind-review.html`)와 반복 확대.
- 유튜브 요약은 클라우드 환경에서 youtube.com이 막혀 측정하지 못했다.

---

## 출처 (2026-12-01 확인)

- Hooks reference: https://code.claude.com/docs/en/hooks
- Hooks guide (압축 후 재주입): https://code.claude.com/docs/en/hooks-guide
- Skills: https://code.claude.com/docs/en/skills
- Plugin manifest reference: https://code.claude.com/docs/en/plugins-reference
- Marketplace reference: https://code.claude.com/docs/en/plugins/marketplace-reference
- Skill 작성 모범 사례 (name/description 규칙): https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices
- ponytail: https://github.com/DietrichGebert/ponytail (README, INSTALL.md, skills/ponytail/SKILL.md)
- caveman: https://tessl.io/registry/juliusbrussee/caveman (라이선스·상표는 저장소 HEAD 기준, phase0-experiments.md)
- 아래는 LEE가 제공한 출처이며 이 문서 작성 중 따로 확인하지 않았다.
  - ponytail 실측 (JetBrains): https://blog.jetbrains.com/ai/2026/07/ponytail-skill-claude-tested/
  - Anthropic 소비자 약관: https://www.anthropic.com/legal/consumer-terms
  - 저장소 가로채기 공격 관련 논문: https://arxiv.org/pdf/2603.16572

## 10. v3: GitHub 공개 스킬 카탈로그로 대화에 맞는 스킬 추천 (LEE 승인, 구현됨)

- LEE 결정: 품질 향상 측정은 목표가 아님. 대화 키워드·문맥에 맞는 스킬을 자동 적용하거나 추천. 대상은 GitHub에서 별 100개 이상 저장소.
- 수집(`tools/catalog/crawl.js`, 관리자만 실행, 훅과 무관): 주제·README 검색 → 라이선스 있고 12개월 내 push된 저장소 4,724개 → SKILL.md가 있는 3,805개에서 이름·설명·제목만 텍스트로 읽고 커밋 고정. 실행하지 않음.
- 색인(`build-index.js`): 같은 스킬 복사본은 별이 가장 많은 쪽으로 합침, 점(.) 폴더와 테스트용 폴더 안 스킬 제외 → 59,298개. BM25 색인을 gzip으로 저장(`catalog/index.json.gz`, 10.9MB). 사람이 읽는 `catalog.json`(스킬별 키워드 10개)은 재생성 가능하므로 저장소에 넣지 않음.
- 매칭 순서: 검토된 기능 스킬(capabilities.json) → 설치된 스킬(Claude에게 한 줄 힌트) → 공개 카탈로그(사용자에게만 보이는 안내, 한 프롬프트에 1개, 세션당 5개). 자동 설치·자동 주입 없음.
- 기준점(`calibrate.js`): 라벨 붙인 예시 25개 중 추천이 나오면 안 되는 10개의 최고점 + 0.5 → min_score 21.4. 추천이 나와야 하는 15개 중 14개 추천(놓친 것: "보안 취약점 리뷰해줘" 18.2점). 기준을 맞추는 데 쓴 예시라 정확도 추정치가 아님.
- 예: "찬반 토론으로 여러 관점 비교해서 결론 내줘" → Council(danielmiessler/LifeOS), "두 입장으로 토론" → ai-meeting-room, 유튜브 요약 → 검토된 youtube-transcript 안내.
- 훅 시간: 색인 포함 프롬프트당 약 0.4초(클라우드 리눅스).
- 다음 후보: 로컬 임베딩으로 문맥 매칭, 추천 스킬 자동 검토.

## 11. v3.1: 대화 중인 모델이 스킬을 찾음, 이름 변경 (LEE 승인)

- LEE 결정: 특정 문구가 아니라 대화 맥락으로 매칭, 별도 결제 없이. 로컬 임베딩(e5-small)과 로컬 LLM(Qwen 1.5B)을 시험했으나 대화 중인 모델이 검색어를 쓰는 방식이 가장 좋았음(22개 예시: 16/17, 잡담 5/5). 상세: 프로젝트 파일 `context-matching-2026-12-01.md`.
- 동작: 훅이 새 작업에 한 줄 안내(약 50토큰) → Claude가 `find-skill` 스킬로 오프라인 색인 검색 → 맞는 것 하나만 답변 끝에 사용자 언어로 안내. 세션당 검색 최대 3번(`max_searches`, 대화 기록 파일로 셈). 비용 대비 효율: 추천 1건 약 1센트(Sonnet).
- 다국어: 일본어·스페인어·중국어·독일어·프랑스어 확인. 분류기와 검토된 기능 스킬 안내는 아직 한국어·영어만.
- 이름: LEE가 room-router에서 skill-automatch로 변경(2026-12-01). `/room`, `/match` 명령 이름은 유지.

## 12. v3.2: LEE 실사용 버그 수정 (2026-12-01)

- 발표 요청에서 PPT 스킬이 추천되지 않음. 원인 1: 검토된 pptx가 설치되지 않았다는 안내가 나가면 카탈로그 검색 안내를 건너뜀 → 둘 다 하도록 수정. 원인 2: 라이선스가 감지되지 않은 저장소(1,607개, anthropics/skills 포함)를 수집에서 뺐음 → 포함하고 "license not stated"로 표시. 스킬 수 59,298 → 75,427.
- `/match`가 대화 대신 분류 이름("general")으로 검색하고, 설치 스킬을 키워드로 엉뚱하게 안내함(arena, watch) → 인자가 없으면 Claude가 대화 맥락으로 find-skill 검색. 모델 모드에서 키워드 기반 설치 스킬 안내 제거(Claude가 설치 목록을 이미 봄). 외부 `npx skills find` 안내 제거.
- 모델 모드에서 훅은 색인을 읽지 않음(0.5초 → 0.03초).

## 13. v3.3: 상황별 시뮬레이션과 교차검증 (2026-12-01, LEE 요청)

- 스킬 순위 사이트와 Anthropic Economic Index로 상황 32개를 선정. 세트 A(111개), B(38개), C(38개)를 각각 따로 작성. 실제 Claude Code(Sonnet) 세션으로 시뮬레이션. 규칙 판정과 가린 모델 판정으로 교차검증. 스크립트는 `bench/sim/`.
- 세트 A: 모델 방식 56/96, 끈 상태 16/96, 키워드 방식 15/96. 정밀도는 모델 방식 100%, 키워드 방식 50%. 잡담 오탐 0/15.
- 약점 수정(v3): 첫 단계로 검색, 작업 종류 위주 검색어, 별 수 가중 강화(4·log10), 후보 5개, 같은 저장소 번역본 중복 제거. 새 세트 C에서 v1 19/32 → v3 24/32, 비용 동일.
- 보고서: 프로젝트 파일 `simulation-report-2026-12-01.md`.

## 14. v0.4: 약점 보완과 한계 해소 (2026-12-01~02, LEE 요청 "약점을 보완해줘. 한계도 타파하고. 최대한 깃허브 별 개수를 많이 받을 수 있게")

- **측정 한계 해소.** 세션마다 새 설정 폴더(메모리·동기화 스킬 없음), 작업 파일 제공, 최대 12턴, 3회 반복, API 오류 세션 재시도, 사용량 한도 메시지 감지(`bench/sim/run2.js`). 판정자는 Sonnet과 Opus 두 개를 따로 쓰고(`judge2.js`), 엉뚱한 대화에 짝지은 추천 51개를 대조군으로 넣어 두 판정자 모두 0건 통과를 확인(`control.js`).
- **원인.** 검색은 했지만 답변 끝에 추천을 쓰는 것을 잊는 경우가 많았음. 끝에 한 번 더 묻는 Stop 훅(차단 방식)은 "맞는 게 없다"며 답을 반복하는 잡음을 만들어 버림. 검색 없이 일한 턴에 늦게 검색시키는 방식도 버림(일을 마친 뒤라 Claude가 쓸모없다고 판단).
- **채택한 구조.** 검색 직후 Claude가 `find.js --pick n --lang xx`로 고른 결과를 기록하고, Stop 훅이 대화 기록에서 그 줄을 찾아 사용자에게만 보이는 한 줄 알림(9개 언어)으로 보여 줌. Claude가 이미 링크를 썼거나 0을 고르면 아무것도 안 보임. 차단하지 않음.
- **고르는 기준.** "분명히 맞는 것"이면 Claude가 0을 너무 자주 골랐음(스프레드시트, 리팩터링, 번역 등). "작업 종류에 맞고 도움이 될 수 있는 것, 직접 할 수 있어도"로 바꿈. find-skill 설명에서 빠졌던 "multi-perspective debate" 예시를 되살림(토론 상황 3/3 → 0/9 → 복구).
- **결과.** 세트 D(조정에 씀, 3회) v0.3.3 26.0/38 → v0.4 32.3/38. 수정에 쓰지 않은 세트 E(1회) 22/38 → 32/38, 상황별 11개 나음·1개 못함(p=0.006). 정밀도 136/140, 잡담 0/32. 작업 대화당 비용 꺼짐 대비 +$0.016.
- **공개 준비.** README 재작성(영문·한국어, 실제 결과 화면), 아이콘, `/match`에 직접 설치 명령(`find.js --install`, 실행하지 않고 출력만), 다른 에이전트용 안내(측정 안 함으로 명시), 월간 카탈로그 갱신 워크플로(저장소 생성 전이라 미시험), 저자 제외 요청 목록(`catalog/exclude.txt`).
- **남은 약점(D+E 합계 4번 중 1번 이하).** 회의록 정리 0/4, 저장소 없는 PR 설명 1/4, diff 리뷰 1/4(영어 요청은 검색 안 함), 채용 페이지 스크래핑 1/4(영어 요청은 검색 안 함), 이력서 1/4(CV 맞춤 스킬 2번 거절). 이력서 외에는 Claude가 검색 없이 바로 처리함.
- **비용 주의.** 시뮬레이션은 LEE 계정 사용량을 씀. 약 400세션에서 5시간 한도에 걸려 그때 결과는 버림.
