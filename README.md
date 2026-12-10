# TOEFL Studio 0.2

첫 방문 시 읽기·듣기·문장 배열·따라 말하기로 진단하고 네 영역별로 학습한다. 체험 모드는 유형당 한 개의 자체 예시를 사용한다. 로그인하고 개인 OpenAI 키를 연결하면 새 문항 생성, 녹음 전사, 주관식 첨삭을 이용한다. 말하기 첨삭은 전사된 내용을 기준으로 한다.

## 실행

프로젝트 루트에서 python -m http.server 8000 --directory docs 실행 후 http://localhost:8000 접속. 녹음에는 HTTPS 또는 localhost와 마이크 권한이 필요하다.

## 운영자 배포

1. Supabase 대상 프로젝트에서 supabase/studio.sql을 한 번 실행한다. 기존 v0.1 테이블과 독립된 추가 스키마다.
2. 암호학적 난수 32바이트를 Base64로 인코딩해 STUDIO_ENCRYPTION_KEY라는 Edge Function Secret에 저장한다. Node 예시: node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))". 이 키를 저장소에 커밋하지 않고 안전하게 백업한다. 변경 시 기존 사용자 키를 다시 연결해야 한다.
3. supabase/functions/tutor/index.ts를 tutor 함수로 배포한다. 기본 SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY가 함수 환경에 있어야 한다. 함수는 Supabase Auth /user에서 매 요청의 사용자를 검증한다.
4. Authentication에서 이메일 회원가입을 활성화하고 Site URL을 배포 주소로 지정한다. 확인 메일 발송용 SMTP를 운영 환경에 설정한다.
5. docs/config.mjs에 프로젝트 URL과 publishable key만 넣고 GitHub Pages 배포 소스를 main /docs로 지정한다.
6. 별도 계정으로 회원가입, 이메일 확인, 키 연결, 문항 생성, 녹음, 기록 재조회를 검증한다. API 사용료는 각 학습자 계정에 청구된다. 데모 기록은 해당 브라우저에만 보관한다. 계정 기록은 DB에 저장하며 새로고침 후 다시 로그인한다.

## 문제 구성

Reading 3종, Listening 4종, Writing 3종, Speaking 2종. 생성 문항은 실제 시험보다 짧은 독립 연습 단위이며 진단 백분율은 연습 지표다. 체험 모드 주관식은 자기 평가다.

