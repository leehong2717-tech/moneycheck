# 머니체크 (MoneyCheck)

알바·월급·실업급여·퇴직금·지원금을 2026년 기준 수치로 바로 계산하는 무료 계산기 모음입니다.
회원가입 없이 브라우저 안에서만 계산하며, 입력값은 서버로 보내지 않습니다.

**웹사이트: <https://moneycheck.pro>**

## 계산기

| 계산기 | 내용 |
| --- | --- |
| [주휴수당 계산기](https://moneycheck.pro/) | 시급·근무시간으로 주휴수당 포함 주급·월급 |
| [실수령액 계산기](https://moneycheck.pro/salary/) | 국민연금 4.75%·건강보험 3.595%·장기요양·고용보험 0.9% 공제 후 금액 |
| [최저임금 계산기](https://moneycheck.pro/minimum-wage/) | 2026년 시급 10,320원 기준 일급·월급과 미달 차액 |
| [3.3% 실수령액 계산기](https://moneycheck.pro/freelancer/) | 사업소득 원천징수(소득세 3% + 지방세 0.3%) 후 금액, 세후→세전 역산 |
| [알바 4대보험 계산기](https://moneycheck.pro/insurance/) | 4대보험 공제액과 3.3% 실수령액 비교, 퇴직금·주휴수당 손실 |
| [3.3% 환급금 계산기](https://moneycheck.pro/tax-refund/) | 5월 종합소득세 신고로 돌려받을 원천징수 환급 예상액 |
| [실업급여 계산기](https://moneycheck.pro/unemployment/) | 1일 구직급여와 소정급여일수, 총 수급액 |
| [퇴직금 계산기](https://moneycheck.pro/severance/) | 평균임금 기준 퇴직금과 예상 퇴직소득세 |
| [지원금 자격 테스트](https://moneycheck.pro/benefits/) | 주거급여·국민취업지원제도·근로장려금 자가진단 |

## 가이드

- [주휴수당 계산법과 지급 조건](https://moneycheck.pro/guides/weekly-holiday-pay/)
- [실업급여 수급조건과 상한액](https://moneycheck.pro/guides/unemployment-benefit/)
- [월급 실수령액과 4대보험 요율](https://moneycheck.pro/guides/net-pay/)
- [퇴직금 계산법과 지급 기준](https://moneycheck.pro/guides/severance-pay/)
- [3.3% 원천징수 환급과 5월 종합소득세 신고](https://moneycheck.pro/guides/tax-refund/)

## 기술

정적 HTML·CSS·Vanilla JS. GitHub Pages로 배포하며 커스텀 도메인 `moneycheck.pro`를 사용합니다.
2026년 최저임금(고용노동부고시 제2025-47호), 4대보험 요율, 실업급여 상·하한, 기준중위소득은
매년 확정 고시에 맞춰 갱신합니다.

## 함께 쓰는 사이트

- [플랜믹스 (PlanMix)](https://aiplanmix.app) — AI·OTT·멤버십 구독료 비교·절약 계산기
