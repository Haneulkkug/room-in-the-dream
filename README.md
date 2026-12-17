# Room in the Dream

> 자신의 방(공간) 연작 — 두 개의 방을 청소하며 방 주인의 기억을 찾아가는 1인칭 웹게임

플레이어로서 방을 청소하고 이 방의 주인의 기억을 찾아보세요.

- 어둡고 삭막한 **자취방**(현재)과, 밝고 따뜻한 **어린 시절의 방**(과거)을 차례로 청소해요.
- 방마다 **유물** 다섯 개를 찾으면 그 물건에 담긴 기억을 읽을 수 있어요.
- 두 방의 기억을 모두 읽으면, 숨겨져 있던 이야기가 드러나요.

설치할 것도, 빌드할 것도 없는 웹 페이지예요. 컴퓨터(키보드와 마우스)에서 플레이해 주세요.

## 조작 방법

| 키 | 하는 일 |
|---|---|
| W A S D | 이동 |
| 마우스 (또는 방향키) | 둘러보기 |
| E 또는 마우스 클릭 | 살펴보기 · 치우기 |
| Space · E · 클릭 | 글 넘기기 |
| Esc | 잠시 멈춤 |

## 플레이하는 방법

### 인터넷 주소로 (GitHub Pages)
GitHub Pages를 켜 두면 `https://haneulkkug.github.io/room-in-the-dream/` 에서 바로 플레이할 수 있어요.
켜는 방법은 아래 [GitHub Pages 켜기](#github-pages-켜기)를 보세요.

### 내 컴퓨터에서
1. 이 페이지 위쪽의 초록색 **Code** 버튼 → **Download ZIP** 을 눌러 내려받아요.
2. 압축을 풀고 `index.html` 을 더블클릭하면 브라우저에서 열려요.

## 글(이야기) 고치는 곳

게임에 나오는 **모든 문장은 [`js/story.js`](js/story.js) 한 파일에** 모여 있어요.
코드는 건드리지 않고 이 파일만 고치면 돼요.

GitHub 웹사이트에서 바로 고치는 법:
1. 저장소에서 `js` 폴더 → `story.js` 를 눌러요.
2. 오른쪽 위의 연필 모양(✏️ Edit this file)을 눌러요.
3. 따옴표 `" "` 안의 문장을 고쳐요.
4. 오른쪽 위 초록색 **Commit changes...** → 다시 **Commit changes** 를 눌러 저장해요.
5. GitHub Pages를 켜 두었다면 1~2분 뒤 게임 주소에서 새로고침하면 바뀐 글이 보여요.

고칠 때 주의할 점:
- 문장은 꼭 큰따옴표 `" "` 안에 있어야 해요. 문장 안에서 따옴표가 필요하면 `' '` 나 `「 」` 를 쓰세요.
- 문장 덩어리 사이의 쉼표 `,` 를 지우면 게임이 켜지지 않아요.
- 한 글 상자 안에서 줄을 바꾸고 싶으면 `\n` 을 쓰세요.
- `{ thought: "..." }` 로 쓴 문장은 플레이어의 속마음으로, 흐린 파란 기울임 글씨로 나와요.
- 게임이 아예 안 켜지면 대부분 따옴표나 쉼표가 하나 빠진 거예요. 방금 고친 곳을 다시 확인해 보세요.

## 그림 넣기 (결말)

결말에는 그림 두 장이 들어갈 자리가 있어요. 그림이 없으면 글만 나와요.

1. 그림 파일 이름을 `ending1.png`, `ending2.png` 로 바꿔요. (jpg라면 `story.js` 의 `image:` 부분도 `.jpg` 로 바꿔 주세요)
2. 저장소의 `assets/images` 폴더로 들어가 **Add file → Upload files** 로 올려요.
3. **Commit changes** 를 눌러 저장해요.

어느 문단에 그림이 나올지는 `js/story.js` 맨 아래 `ending` 부분에서 `image:` 가 붙은 줄을 옮기면 바뀌어요.

## 배경음악 넣기

효과음(문 여는 달칵 소리, 휴대폰 진동 등)은 브라우저가 직접 만들어 내서 따로 파일이 필요 없어요.
배경음악은 지금은 조용한 기본 소리가 나오고, 무료 배포 음원을 넣으면 그 음악으로 바뀌어요.

| 파일 이름 | 나오는 곳 |
|---|---|
| `assets/audio/room1.mp3` | 어두운 자취방 |
| `assets/audio/room2.mp3` | 밝은 어린 시절 방 |
| `assets/audio/ending.mp3` | 결말 |

`assets/audio` 폴더에 위 이름으로 올리면 돼요(올리는 방법은 그림과 같아요).
음원을 받은 곳의 이용 조건(출처 표기 등)을 꼭 확인하고, 필요하면 `js/story.js` 의 `credits` 에 적어 주세요.

무료 음원을 찾을 수 있는 곳 예시: 유튜브 오디오 보관함, Pixabay Music, freesound.org (음원마다 이용 조건이 달라요)

## GitHub Pages 켜기

저장소 주인 계정으로 한 번만 하면 돼요.

1. 저장소 위쪽 메뉴에서 **Settings** 를 눌러요.
2. 왼쪽 메뉴에서 **Pages** 를 눌러요.
3. **Build and deployment** 아래 **Source** 가 **Deploy from a branch** 인지 확인해요.
4. 그 아래 **Branch** 에서 `main` 을 고르고, 옆 폴더 칸은 `/ (root)` 그대로 두고 **Save** 를 눌러요.
5. 1~3분 기다린 뒤 같은 화면을 새로고침하면 위쪽에 `Your site is live at ...` 주소가 떠요. 그 주소가 게임 주소예요.

## 파일 구성

```
index.html        게임 화면
css/style.css     글 상자·화면 꾸미기
js/story.js       ★ 모든 문장 (여기만 고치면 돼요)
js/game.js        게임 본체 (방, 움직임, 연출)
js/audio.js       효과음·배경음
js/models.js      가구 3D 모델 (Kenney Furniture Kit · Quaternius Ultimate House Interior Pack, 둘 다 CC0)
lib/three.min.js  3D 엔진 three.js r149 (MIT License)
lib/GLTFLoader.js 3D 모델 읽는 도구 (three.js r149, MIT License)
assets/models/    가구 모델 라이선스 문서
assets/images/    결말 그림 넣는 곳
assets/audio/     배경음악 넣는 곳
```

## 라이선스

이 프로젝트는 [MIT License](LICENSE)로 공개해요.
3D 엔진 three.js 와 모델 읽는 도구(GLTFLoader)는 three.js 저자들의 MIT License를 따라요([lib/LICENSE-three.txt](lib/LICENSE-three.txt)).

### 사용한 에셋

| 에셋 | 만든 곳 | 라이선스 | 쓴 곳 |
|---|---|---|---|
| Furniture Kit 2.0 (bedSingle, desk, chairDesk, chairRounded, bookcaseClosedWide, bookcaseClosedDoors, kitchenFridgeSmall, laptop, cardboardBoxClosed, trashcan, lampSquareCeiling, lampRoundTable, rugRectangle, rugRound, pillow) | [Kenney](https://www.kenney.nl) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (퍼블릭 도메인, 출처 표기 의무 없음) | 방 1·2의 침대, 책상, 의자, 책장, 옷장, 작은 냉장고, 노트북, 택배 상자, 쓰레기통, 천장등, 공부 스탠드, 러그, 쿠션 |
| Ultimate House Interior Pack (Curtains_Single, Drawer_1, Houseplant_4) | [Quaternius](https://quaternius.com) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (퍼블릭 도메인, 출처 표기 의무 없음) | 방 1 서랍장, 방 2 커튼과 화분 |

- 원본 라이선스 문서: [assets/models/Kenney-Furniture-Kit-License.txt](assets/models/Kenney-Furniture-Kit-License.txt), [assets/models/Quaternius-Ultimate-House-Interior-Pack-License.txt](assets/models/Quaternius-Ultimate-House-Interior-Pack-License.txt)
- Quaternius 모델은 OBJ 파일을 GLB로 바꿔서 넣었어요. `js/models.js` 안에서 이름이 q로 시작하는 모델이에요.
- 모델은 색만 방 분위기에 맞게 바꾸고, 파일 크기를 줄인 뒤(glTF Transform) `js/models.js` 에 글자(base64)로 넣었어요. 그래서 `index.html` 을 더블클릭해서 열어도 그대로 보여요.
- 토끼 인형, 드림캐처, 쓰레기, 유물 같은 이야기 속 물건은 코드로 직접 만든 모양이에요.
