# 급식실 타이쿤

제공된 스프라이트로 조립한 한국어 세로형 배식 게임입니다. 흰 윤곽 수만큼 밥·국·반찬을 눌러 60초 동안 식판을 완성합니다.

## 콤보 업데이트

- 밥·국·반찬은 각각 최대 5개입니다. 학생별 총량 범위에서 총량을 먼저 뽑고, 그 합을 만드는 주문을 무작위로 고릅니다.
- 음식이 착지하면 10점, 식판을 완성하면 50점을 얻습니다. 실수 없이 3판 연속으로 완성하면 30점을 추가로 받고, 연속 보너스는 판마다 10점씩 올라 최대 100점이 됩니다.
- 주문이 남아 있을 때 이미 채운 열을 누르면 초과 반응이 나오고 최대 50점을 잃습니다. 0.8초간 배식 입력이 잠기며, 타이머는 계속 흐릅니다. 초과한 식판은 연속 기록을 끊고, 결과 화면에 그 판까지 달성한 최고 연속 기록이 표시됩니다.

## GitHub에 올리기

1. `LunchRush-Combo-GitHub.zip`을 풀고 파일을 기존 게임 저장소의 최상위에 복사합니다. `index.html`, `.nojekyll`, `assets/`가 같은 위치에 있어야 합니다. GitHub Desktop에서 변경 내용을 커밋한 뒤 **Push origin**을 누릅니다. [GitHub Desktop 커밋 안내](https://docs.github.com/en/desktop/making-changes-in-a-branch/committing-and-reviewing-changes-to-your-project-in-github-desktop)
2. 게임을 웹에서 실행하려면 저장소의 **Settings → Pages**에서 **Deploy from a branch**를 선택하고, 업로드한 브랜치(보통 `main`)와 **`/(root)`**를 지정한 뒤 **Save**를 누릅니다. [GitHub Pages 설정 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. 배포가 완료되면 **Settings → Pages → Visit site**에서 게임을 엽니다. `LunchRush`라는 이름의 프로젝트 저장소라면 기본 주소 형식은 `https://사용자명.github.io/LunchRush/`입니다. GitHub Pages에서는 브라우저가 정적 파일을 로드하므로 Node.js를 따로 실행할 필요가 없습니다. [GitHub Pages 사이트 만들기](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

## 실행 방법

`index.html`이 있는 폴더에서 Node.js로 실행합니다.

```sh
node serve.mjs
```

브라우저에서 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)을 열고 **배식 시작**을 누릅니다. PC에서는 왼쪽·아래쪽·오른쪽 방향키로 밥·국·반찬을 배식할 수 있습니다.

휴대폰에서 실행하려면 같은 Wi-Fi에 연결한 PC에서 `node serve.mjs --host 0.0.0.0`으로 시작합니다. 휴대폰 브라우저에서 터미널에 표시되는 같은 네트워크 주소를 엽니다.

## 검수 결과

```sh
node test.mjs
```

규칙 테스트 7개가 통과했습니다. 배포용 코드의 주문 조합, 학생 등장 순서, 3·4·5층 좌표, 보너스 기준과 상한, 초과 입력, 종료 직전 정산과 재도전을 테스트합니다.

| 시나리오 | 확인 결과 |
| --- | --- |
| 동시 터치와 5층 연타 | 밥과 국을 동시에 배식한 뒤 국을 연타해 다섯 칸에 순서대로 착지시켰습니다. |
| 초과 입력과 식판 완성 | 여섯 번째 국에 빨간 ×와 학생 표정이 표시됐습니다. 630ms에 60점에서 10점으로 한 번만 내려갔고, 800ms부터 입력이 재개됐습니다. 해당 식판에는 기본 완성 점수만 반영됐습니다. |
| 콤보와 결과 | 세 번째 깨끗한 식판의 11인분에 190점이 반영됐습니다. 콤보 안내 중에도 다음 학생에게 배식했고, 결과에 최고 연속 3판이 표시됐습니다. |
| 마감과 재도전 | 59.95초에 접수된 낙하와 초과 감점이 정산됐고, 60.00초부터 새 입력이 거부됐습니다. 재도전 시 점수, 콤보, 잠금 상태가 초기화됐습니다. |

Windows Chrome에서 모바일 화면과 두 손가락 입력을 에뮬레이션했습니다. Node 정적 서버 응답은 Windows 명명 파이프를 거쳐 Chrome에 전달했고, GitHub Pages 형식의 저장소 경로에서도 게임 시작과 착지를 확인했습니다.
