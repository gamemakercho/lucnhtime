# 급식실 타이쿤

제공된 스프라이트로 조립한 한국어 세로형 배식 게임입니다. 흰 윤곽 수만큼 밥·국·반찬을 눌러 60초 동안 식판을 완성합니다.

## GitHub에 올리기

1. [GitHub에서 빈 저장소](https://github.com/new)를 만들고 `LunchRush-GitHub.zip`을 풉니다. 저장소 첫 화면의 **uploading an existing file** 또는 **Add file → Upload files**에서 압축을 푼 내용을 올리고 커밋합니다. `index.html`, `.nojekyll`, `assets/`는 모두 저장소의 최상위에 둡니다. [GitHub 파일 업로드 안내](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)
2. 게임을 웹에서 실행하려면 저장소의 **Settings → Pages**에서 **Deploy from a branch**를 선택하고, 업로드한 브랜치(보통 `main`)와 **`/(root)`**를 지정한 뒤 **Save**를 누릅니다. [GitHub Pages 설정 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. 배포가 완료되면 **Settings → Pages → Visit site**에서 게임을 엽니다. `LunchRush`라는 이름의 프로젝트 저장소라면 기본 주소 형식은 `https://사용자명.github.io/LunchRush/`입니다. GitHub Pages에서는 브라우저가 정적 파일을 로드하므로 Node.js를 따로 실행할 필요가 없습니다. [GitHub Pages 사이트 만들기](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)

Git 명령으로 올리려면 압축을 푼 폴더에서 아래 명령을 실행합니다. `YOUR-ACCOUNT`와 `LunchRush`를 실제 저장소 주소에 맞게 바꿉니다.

```sh
git init -b main
git add .
git commit -m "Add LunchRush game"
git remote add origin https://github.com/YOUR-ACCOUNT/LunchRush.git
git push -u origin main
```

## 실행 방법

`index.html`이 있는 폴더에서 Node.js로 실행합니다.

```sh
node serve.mjs
```

브라우저에서 [http://127.0.0.1:4173/](http://127.0.0.1:4173/)을 열고 **배식 시작**을 누릅니다. PC에서는 왼쪽·아래쪽·오른쪽 방향키로 밥·국·반찬을 배식할 수 있습니다.

휴대폰에서 실행하려면 같은 Wi-Fi에 연결한 PC에서 `node serve.mjs --host 0.0.0.0`으로 시작합니다. 휴대폰 브라우저에서 터미널에 표시되는 같은 네트워크 주소를 엽니다.

## 검수 결과

| 시나리오 | 확인 결과 |
| --- | --- |
| 처음 시작 | 운동부 학생, 1:00, 0점과 세 열의 3·3·3 윤곽을 확인했습니다. |
| 밥 두 번 연타 | 두 탭이 각각 맨 아래 칸과 바로 위 칸을 예약했습니다. 두 번째 밥의 낙하와 착지를 렌더에서 확인했습니다. |
| 두 손 동시 탭 | 두 터치 포인터로 밥과 국을 동시에 눌러 각 열에 한 개씩 배식했습니다. 길게 누르기와 드래그에서 추가 배식은 없었습니다. |
| 초과 입력 | 밥 3개를 착지시킨 뒤 한 번 더 누르면 30점에서 20점으로 내려갔고 밥은 3개로 유지됐습니다. |
| 첫 식판 완성 | 정확한 9번 입력으로 140점·1판이 됐습니다. 다음 학생은 빈 식판으로 시작했습니다. |
| 주문 수 변화 | `[1, 3, 2]`를 주입해 밥·국·반찬 윤곽이 각각 아래부터 1·3·2칸에 표시됨을 확인했습니다. |
| 종료 경계 | 59.95초에 예약한 마지막 음식은 착지 점수와 완성 보너스를 받았습니다. 60.00초의 입력은 거부됐고 새 학생은 나오지 않았습니다. |
| 결과 | 실제 140점·1판 및 무입력 0점·0판 결과를 확인했습니다. 12,345점을 주입해 숫자, 단위, 조리사, 재시도 버튼이 한 화면에 들어가는 것도 확인했습니다. |
| 재시작 3회 | 매번 1:00, 0점, 첫 주문으로 돌아갔고 탭 한 번당 음식이 한 개씩 생성됐습니다. |
| 작은 휴대폰·태블릿·복귀 | 360×640, 390×844, 768×1024 CSS 픽셀에서 배식 버튼의 전체 터치 영역을 확인했습니다. 가로 회전과 탭 전환 후 주문과 타이머가 유지됐습니다. |

Windows의 Chrome 158에서 브라우저 자동화로 검수했습니다. 작은 휴대폰과 태블릿의 화면 크기, 회전, 두 손가락 입력은 Chrome에서 에뮬레이션했습니다. 탭 전환은 브라우저 탭을 실제로 전환해 검증했습니다. 마감 경계와 주문 수는 값을 주입해 재현했습니다. 시간을 조작하지 않은 무입력 판도 60초가 지난 뒤 0점·0판으로 종료됐습니다.

이 작업 환경은 로컬 TCP 접속을 제한합니다. Node 정적 서버의 HTTP 응답을 Windows 명명 파이프로 받아 DevTools를 통해 Chrome에 전달한 환경에서도 10개 시나리오를 모두 통과했습니다.
