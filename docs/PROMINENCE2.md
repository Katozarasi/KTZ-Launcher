# 프로미넌스2 모드팩

KTZ 3.5.1에서 서버 선택 화면에 `prominence2`를 추가한다. 이 버전부터 전용 설치 코드와 파일 목록을 함께 제공한다. 앱은 온라인 서버 목록을 읽은 뒤 카드 하나를 추가한다. 온라인 `distribution.json`과 이전 런처용 캐시에 이 항목을 넣지 않는다. 설치 프로그램 또는 포터블 전체를 전달한다.

## 최초 설치와 복구

- Minecraft 1.20.1, Fabric 0.19.5, Java 17을 사용한다. 기본 클라이언트 메모리는 8GB다. 서버 주소와 런처 메타데이터는 `app/assets/js/prominence2.js`에서 관리한다.
- `app/assets/prominence2/manifest.json`이 설치할 파일과 크기, SHA-256을 정한다. CurseForge 원본 ZIP과 개별 추가 파일은 원래 다운로드 주소에서 받는다. 런처에 동봉한 한글화와 설정은 `app/assets/prominence2/defaults`에서 읽는다.
- 새 프로필은 `instances/prominence2`에 설치한다. 모드, 리소스팩, 셰이더팩, 데이터팩과 일부 고정 데이터의 무결성을 다시 검사한다. 사용자 옵션과 일반 설정은 없을 때만 복사한다. 사용자가 추가한 파일을 일괄 삭제하지 않는다. 원본 다운로드 캐시는 `common/packs/prominence2`에 있다.
- 서버 바로 접속을 켜면 PLAY에서 해당 서버로 연결한다. 주소 변경 시 런처 빌드도 갱신한다.

## 배포본 다시 만들기

현재 생성기는 CurseForge 466901의 10364740 파일과 검토된 4.2.0 한글 패치 구성을 기준으로 한다. Node 22에서 `CF_PROFILE`에 게임 폴더, `CF_PACK_ZIP`에 원본 클라이언트 ZIP을 지정한다. 서버팩 ZIP은 사용할 수 없다.

1. `npm run pack:prominence`로 동봉 파일과 목록을 재생성한다. 계정 정보, 개인 월드, 인증 파일, 지도 기록이 섞이지 않았는지 변경 내용을 검토한다. 개별 모드의 다운로드 주소를 임의로 변경하지 않는다.
2. Fabric 메타데이터 갱신이 필요한 경우 `node tools/build-prominence-loader.js`로 생성한다. 프로필 파일에서 실행 시점마다 달라지는 시간값은 제외한다.
3. `npm run test:prominence`, `npm run test:launcher-runtime`, `npm run test:care`를 실행한다. Electron으로 `tools/test-prominence-ui.cjs`와 `tools/test-redesign-ui.cjs`를 실행해 새 카드와 기존 화면을 확인한다.
4. 앱과 잠금 파일의 버전을 맞추고 Windows 빌드에 `--publish never`를 사용한다. `node tools/verify-release.js <빌드폴더>`로 설치본과 업데이트 파일을 확인한다. 패키지에 포함된 앱으로 새 폴더에 설치해 전체 파일 해시를 비교한다.
5. 공개 배포 전 실제 계정 로그인과 서버 입장을 확인하고 동봉 자료의 배포 조건을 검토한다. 기존 버전의 앱이 받는 서버 목록만 먼저 갱신하면 전용 설치 기능이 제공되지 않는다.
