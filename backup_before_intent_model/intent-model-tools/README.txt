작은 분류 모델 만드는 도구 (확장 프로그램에는 안 쓰임, 다시 학습할 때만)
1) python3 gen.py 3 1000 > train.json   (학습 문장 만들기. gen.py 안의 낱말·틀을 늘리면 더 똑똑해짐)
2) python3 train.py train.json 96 5      (torch 필요. model.bin 이 나옴)
3) model.bin 을 background/intent-model/intents.bin 으로 복사
시험: node evalhybrid.mjs test.tsv test_messy.tsv test_novel.tsv (harness.mjs 가 ../ext/... 경로를 씀, 경로는 맞춰서)
끄기: 설정 > 작은 AI 모델 체크 해제. 완전히 되돌리기: backup_before_intent_model 폴더의 파일을 원래 자리에 덮어쓰기.
