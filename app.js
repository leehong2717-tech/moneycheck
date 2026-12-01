/* =====================================================================
   머니체크(MoneyCheck) 계산 엔진 · 2026년 기준
   5개 계산기(주휴수당 / 실수령액 / 실업급여 / 퇴직금 / 지원금 자격)를
   한 파일에서 처리합니다. 페이지에는 <main data-calc="..."> 로 구분합니다.
   ===================================================================== */
(function () {
  "use strict";
  var MC = window.MC;
  var nf = new Intl.NumberFormat("ko-KR");
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var fmt = function (n) { n = Math.round(Number(n) || 0); return nf.format(n); };
  var won = function (n) { return fmt(n) + "원"; };
  var cut10 = function (n) { return Math.max(0, Math.floor((Number(n) || 0) / 10) * 10); };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var num = function (el) { if (!el) return 0; return Number(String(el.value).replace(/[^\d.-]/g, "")) || 0; };
  var pct = function (n) { return (Math.round(n * 10) / 10).toFixed(1) + "%"; };
  var eok = function (n) { return n >= 100000000 ? (Math.round(n / 10000000) / 10) + "억" : fmt(n) + "원"; };

  /* ---------------------------------------------------------------
     계산 기초 함수
     --------------------------------------------------------------- */
  function pension(monthly) {
    var base = clamp(monthly, MC.insurance.pensionMin, MC.insurance.pensionMax);
    return cut10(base * MC.insurance.pension);
  }
  function health(monthly) { return cut10(monthly * MC.insurance.health); }
  function care(h) { return cut10(h * MC.insurance.careRate); }
  function employment(monthly) { return cut10(monthly * MC.insurance.employ); }

  function earnedDeduction(total) {
    if (total <= 5000000) return total * 0.7;
    if (total <= 15000000) return 3500000 + (total - 5000000) * 0.4;
    if (total <= 45000000) return 7500000 + (total - 15000000) * 0.15;
    if (total <= 100000000) return 12000000 + (total - 45000000) * 0.05;
    return Math.min(20000000, 14750000 + (total - 100000000) * 0.02);
  }
  function taxOn(base) {
    var b = MC.taxBrackets;
    for (var i = 0; i < b.length; i++) {
      if (base <= b[i][0]) return Math.max(0, base * b[i][1] - b[i][2]);
    }
    return 0;
  }
  function wageCredit(calcTax, total) {
    var credit = calcTax <= 1300000 ? calcTax * 0.55 : 715000 + (calcTax - 1300000) * 0.3;
    var limit = total <= 33000000 ? 740000 : total <= 70000000 ? 660000 : total <= 120000000 ? 500000 : 200000;
    return Math.min(credit, limit);
  }
  /* 연간 근로소득세(결정세액) — 소득세법 조문 기반 간이계산 */
  function annualTax(taxableMonthly, dependents, pensionM, healthM) {
    var total = taxableMonthly * 12;
    var earned = total - earnedDeduction(total);
    var deduct = 1500000 * dependents + pensionM * 12 + healthM * 12;
    var base = Math.max(0, Math.floor((earned - deduct) / 1000) * 1000);
    var calcTax = taxOn(base);
    var credit = wageCredit(calcTax, total);
    var decided = Math.max(0, calcTax - credit);
    return {
      total: total, earned: earned, deduct: deduct, base: base,
      calcTax: calcTax, credit: credit, decided: decided,
      monthly: decided / 12, monthlyLocal: (decided * 0.1) / 12
    };
  }

  /* 퇴직소득세(간이) */
  function severanceTax(pay, years) {
    if (pay <= 0) return { tax: 0, local: 0, base: 0 };
    var y = Math.floor(years);
    if (y < 1) return { tax: 0, local: 0, base: 0 };
    var ded;
    if (y <= 5) ded = 1000000 * y;
    else if (y <= 10) ded = 5000000 + 2000000 * (y - 5);
    else if (y <= 20) ded = 15000000 + 2500000 * (y - 10);
    else ded = 40000000 + 3000000 * (y - 20);
    var income = Math.max(0, pay - ded);
    var converted = income * 12 / y;
    var cded;
    if (converted <= 8000000) cded = converted;
    else if (converted <= 70000000) cded = 8000000 + (converted - 8000000) * 0.6;
    else if (converted <= 100000000) cded = 45000000 + (converted - 70000000) * 0.55;
    else if (converted <= 300000000) cded = 61500000 + (converted - 100000000) * 0.45;
    else cded = 151500000 + (converted - 300000000) * 0.35;
    var base = Math.max(0, converted - cded);
    var tax = taxOn(base) * y / 12;
    return { tax: tax, local: tax * 0.1, base: base, converted: converted, ded: ded };
  }

  /* 국민취업지원제도 · 근로장려금 · 주거급여 공통 */
  function median(n) { return MC.medianIncome[clamp(n, 1, 6)] || MC.medianIncome[1]; }
  var REGION = ["서울", "경기·인천", "광역시·세종", "그 외 지역"];

  function eitcAmount(annual, type, assets) {
    var t = MC.eitc[type];
    if (!t) return 0;
    if (annual >= t.income) return 0;
    var amt;
    if (annual < t.flatFrom) amt = annual * t.cap / t.flatFrom;
    else if (annual < t.flatTo) amt = t.cap;
    else amt = t.cap - (annual - t.flatTo) * t.cap / (t.income - t.flatTo);
    if (assets >= MC.eitc.assetCap) return 0;
    if (assets >= MC.eitc.assetHalf) amt = amt * 0.5;
    return Math.max(amt > 0 ? MC.eitc.min : 0, amt);
  }

  /* ---------------------------------------------------------------
     결과 카드 공통 렌더
     --------------------------------------------------------------- */
  var last = null;
  function renderResult(m) {
    last = m;
    $("#resultTitle").textContent = m.title;
    $("#resAmount").innerHTML = fmt(m.amount) + "<small>원</small>";
    $("#resSub").innerHTML = m.sub || "";
    var pb = $("#resPairs");
    if (m.pairs && m.pairs.length) {
      pb.style.gridTemplateColumns = "repeat(" + m.pairs.length + ",1fr)";
      pb.innerHTML = m.pairs.map(function (p) {
        return "<div><span>" + p.label + "</span><strong>" + p.value + "</strong></div>";
      }).join("");
      pb.hidden = false;
    } else pb.hidden = true;

    var bar = $("#resBar"), legend = $("#resLegend");
    var segs = (m.segments || []).filter(function (s) { return s.value > 0.5; });
    if (segs.length > 1) m = Object.assign({}, m, { segments: segs });
    if (segs.length > 1 && m.segments.length > 1) {
      var sum = m.segments.reduce(function (a, s) { return a + Math.max(0, s.value); }, 0) || 1;
      bar.hidden = false; legend.hidden = false;
      bar.innerHTML = m.segments.map(function (s) {
        return '<i style="width:' + (Math.max(0, s.value) / sum * 100).toFixed(2) + '%"></i>';
      }).join("");
      legend.innerHTML = m.segments.map(function (s, i) {
        return '<span><b style="background:var(--bar-' + (i + 1) + ')"></b>' + s.label + "</span>";
      }).join("");
    } else { bar.hidden = true; legend.hidden = true; }

    $("#resBreakdown").innerHTML = (m.rows || []).map(function (r) {
      return '<div class="brow' + (r.total ? " total" : "") + '"><span class="n">' + r.n +
        (r.em ? "<em>" + r.em + "</em>" : "") + '</span><span class="v">' + r.v + "</span></div>";
    }).join("");

    var note = $("#resNote");
    if (m.note) { note.hidden = false; note.className = "res-note " + (m.noteType || ""); note.innerHTML = m.note; }
    else note.hidden = true;
  }

  /* ---------------------------------------------------------------
     1) 주휴수당
     --------------------------------------------------------------- */
  var weekly = {
    el: { wage: "#wage", hours: "#hours", days: "#days" },
    calc: function () {
      var wage = num($("#wage")), hours = num($("#hours")) || 0, days = num($("#days")) || 0;
      var weekH = hours * days;
      var hasHoliday = weekH >= 15;
      var holidayH = hasHoliday ? Math.min(8, weekH / 40 * 8) : 0;
      var paidH = weekH + holidayH;
      var weekPay = wage * paidH;
      /* 주 40시간(주휴 8시간)은 법정 월 환산시간 209시간을 그대로 쓴다 */
      var monthH = paidH >= 48 ? 209 : paidH * 365 / 7 / 12;
      var monthPay = Math.round(wage * monthH);
      var holdayPay = wage * holidayH;

      var pn = pension(monthPay), hl = health(monthPay), cr = care(hl), em = employment(monthPay);
      var ins = pn + hl + cr + em;
      var tax33 = cut10(monthPay * 0.033);
      var netIns = Math.max(0, monthPay - ins);
      var net33 = Math.max(0, monthPay - tax33);

      var note, noteType;
      if (wage < MC.minWage.hourly) {
        note = "입력한 시급이 <b>2026년 최저임금 " + fmt(MC.minWage.hourly) + "원</b>보다 낮아요. 최저임금 미만은 법 위반이니 사장님과 확인해 보세요.";
        noteType = "warn";
      } else if (!hasHoliday) {
        note = "주 소정근로시간이 <b>" + weekH + "시간</b>이라 주 15시간 미만이에요. 주휴수당은 주 15시간 이상 근무할 때 발생합니다.";
        noteType = "warn";
      } else {
        note = "주 15시간 이상 <b>개근</b>했다면 주휴수당(" + weekH.toFixed(1).replace(/\.0$/, "") + "시간 기준 " + fmt(holidayH) + "시간분)이 발생해요.";
        noteType = "good";
      }

      renderResult({
        title: "주휴수당 포함 주급",
        amount: weekPay,
        sub: "주 " + weekH.toFixed(1).replace(/\.0$/, "") + "시간 + 주휴 " + holidayH.toFixed(1).replace(/\.0$/, "") + "시간 · 예상 월급 " + won(monthPay),
        pairs: [
          { label: "예상 월급(세전)", value: won(monthPay) },
          { label: "4대보험 실수령", value: won(netIns) }
        ],
        segments: [
          { label: "기본급", value: wage * weekH },
          { label: "주휴수당", value: holdayPay }
        ],
        rows: [
          { n: "기본 주급", em: weekH + "h", v: won(wage * weekH) },
          { n: "주휴수당", em: holidayH.toFixed(1).replace(/\.0$/, "") + "h", v: won(holdayPay) },
          { n: "주급 합계", v: won(weekPay), total: true },
          { n: "월 환산(세전)", em: "4.345주", v: won(monthPay) },
          { n: "3.3% 공제", em: "소득세 3%+지방 0.3%", v: "−" + won(tax33) },
          { n: "3.3% 실수령", v: won(net33) },
          { n: "4대보험 공제", em: "근로자 부담", v: "−" + won(ins) },
          { n: "4대보험 실수령", v: won(netIns) }
        ],
        note: note,
        noteType: noteType,
        share: { line: "시급 " + fmt(wage) + "원 · 주 " + days + "일 " + hours + "시간", label: "주급" }
      });
    }
  };

  /* ---------------------------------------------------------------
     2) 월급 실수령액
     --------------------------------------------------------------- */
  var salaryMode = "annual"; /* annual | monthly */
  var empType = "insurance"; /* insurance | freelance */

  var salary = {
    calc: function () {
      var raw = num($("#salary"));
      var monthly = salaryMode === "annual" ? raw / 12 : raw;
      var annual = salaryMode === "annual" ? raw : raw * 12;
      var nontax = Math.min(num($("#nontax")), 200000);
      var nontaxInput = num($("#nontax"));
      var deps = Number(($("#dependents") || {}).value || 1);
      var taxable = Math.max(0, monthly - nontax);
      if ($("#salaryTag")) $("#salaryTag").textContent = salaryMode === "annual" ? "연봉" : "월급";

      var pn = pension(taxable), hl = health(taxable), cr = care(hl), em = employment(taxable);
      var ins = pn + hl + cr + em;
      var t = annualTax(taxable, deps, ins ? pn : 0, hl + cr);
      var tax = Math.floor(t.monthly / 10) * 10;
      var local = Math.floor(t.monthlyLocal / 10) * 10;
      var net, totalDeduct;
      if (empType === "freelance") {
        var wh = cut10(monthly * 0.033);
        tax = cut10(monthly * 0.03); local = cut10(monthly * 0.003);
        ins = 0; pn = hl = cr = em = 0;
        net = monthly - tax - local;
        totalDeduct = tax + local;
      } else {
        net = monthly - ins - tax - local;
        totalDeduct = ins + tax + local;
      }

      var rows = [];
      if (empType === "freelance") {
        rows.push({ n: "사업소득세", em: "3%", v: "−" + won(tax) });
        rows.push({ n: "지방소득세", em: "0.3%", v: "−" + won(local) });
      } else {
        rows.push({ n: "국민연금", em: "4.75%", v: "−" + won(pn) });
        rows.push({ n: "건강보험", em: "3.595%", v: "−" + won(hl) });
        rows.push({ n: "장기요양보험", em: "건보료의 13.14%", v: "−" + won(cr) });
        rows.push({ n: "고용보험", em: "0.9%", v: "−" + won(em) });
        rows.push({ n: "소득세", em: "간이 추정", v: "−" + won(tax) });
        rows.push({ n: "지방소득세", em: "소득세의 10%", v: "−" + won(local) });
      }
      rows.push({ n: "공제 합계", v: "−" + won(totalDeduct), total: true });
      rows.push({ n: "월 실수령액", v: won(net) });

      var note, noteType;
      if (nontaxInput > 200000) {
        note = "식대 등 비과세는 월 <b>20만원</b>까지만 인정돼요. 초과분 " + won(nontaxInput - 200000) + "은 과세 대상으로 계산했습니다.";
        noteType = "warn";
      } else if (empType === "freelance") {
        note = "3.3%는 사업소득 원천징수예요. 다음 해 5월 종합소득세 신고에서 실제 세금이 달라질 수 있습니다.";
        noteType = "info";
      } else {
        note = "회사가 떼는 소득세는 근로소득 간이세액표 기준이라, 실제 급여명세서와 <b>수천~수만 원</b> 차이가 날 수 있어요.";
        noteType = "info";
      }

      renderResult({
        title: "월 실수령액(예상)",
        amount: net,
        sub: "세전 월급 " + won(monthly) + " · 공제 " + won(totalDeduct) + " (" + pct(totalDeduct / (monthly || 1) * 100) + ")",
        pairs: [
          { label: "연 실수령액", value: won(net * 12) },
          { label: "월 공제 합계", value: won(totalDeduct) }
        ],
        segments: empType === "freelance"
          ? [{ label: "실수령", value: net }, { label: "세금", value: tax + local }]
          : [{ label: "실수령", value: net }, { label: "4대보험", value: ins }, { label: "소득세·지방세", value: tax + local }],
        rows: rows,
        note: note,
        noteType: noteType,
        share: { line: (salaryMode === "annual" ? "연봉 " + fmt(annual) + "원" : "월급 " + fmt(monthly) + "원") + " · " + (empType === "freelance" ? "3.3% 공제" : "4대보험·세금 공제"), label: "월 실수령" }
      });
    }
  };

  /* ---------------------------------------------------------------
     3) 실업급여(구직급여)
     --------------------------------------------------------------- */
  var unemployment = {
    calc: function () {
      var avg = num($("#avgSalary"));
      var hours = clamp(num($("#hours")) || 8, 1, 8);
      var months = clamp(num($("#months")) || 0, 0, 600);
      var age = clamp(num($("#age")) || 0, 15, 99);
      var disabled = !!($("#disabled") && $("#disabled").checked);
      if ($("#monthsTag")) $("#monthsTag").textContent = months < 12 ? months + "개월" : Math.floor(months / 12) + "년";

      var dailyAvg = avg / 30;
      var floorBase = MC.minWage.hourly * hours;
      var base = Math.max(dailyAvg, floorBase);
      var capped = Math.min(base, MC.unemployment.baseDailyCap);
      var raw = capped * MC.unemployment.ratio;
      var low = MC.minWage.hourly * MC.unemployment.lowRatioOfMinWage * Math.min(hours, MC.unemployment.maxHours);
      var daily = Math.max(raw, low);
      var capHit = daily >= MC.unemployment.capDaily - 0.5;
      daily = Math.min(daily, MC.unemployment.capDaily);
      var floorHit = daily <= low + 0.5;

      var years = months / 12;
      var over50 = age >= 50 || disabled;
      var days;
      if (years < 1) days = 120;
      else if (years < 3) days = over50 ? 180 : 150;
      else if (years < 5) days = over50 ? 210 : 180;
      else if (years < 10) days = over50 ? 240 : 210;
      else days = over50 ? 270 : 240;

      var total = daily * days;
      var basis = years < 1 ? "1년 미만" : years < 3 ? "1~3년" : years < 5 ? "3~5년" : years < 10 ? "5~10년" : "10년 이상";

      var note;
      if (capHit) note = "1일 <b>상한액 " + fmt(MC.unemployment.capDaily) + "원</b>이 적용됐어요. 퇴직 전 월급이 더 높아도 하루 " + fmt(MC.unemployment.capDaily) + "원까지만 받습니다.";
      else if (floorHit) note = "1일 <b>하한액 " + fmt(low) + "원</b>이 적용됐어요. 평균임금의 60%가 하한보다 낮아 하한으로 올려 계산했습니다.";
      else note = "퇴직 전 평균임금의 60%가 그대로 적용됐어요. 상한 " + fmt(MC.unemployment.capDaily) + "원·하한 " + fmt(low) + "원 사이의 금액입니다.";
      note += " 2027년부터는 <b>주 6일 지급</b> 방식으로 바뀔 예정이라, 같은 총액을 더 긴 기간에 나눠 받게 됩니다.";

      renderResult({
        title: "1일 구직급여(예상)",
        amount: daily,
        sub: "소정급여일수 " + days + "일 · 총 예상 " + won(total),
        pairs: [
          { label: "총 예상 수급액", value: won(total) },
          { label: "월 환산(30일)", value: won(daily * 30) }
        ],
        rows: [
          { n: "1일 평균임금", em: "월급÷30", v: won(dailyAvg) },
          { n: "기초일액", em: "상한 113,500원", v: won(capped) },
          { n: "1일 구직급여", v: won(daily), total: true },
          { n: "소정급여일수", em: basis + (over50 ? " · 50세 이상" : ""), v: days + "일" },
          { n: "총 예상 수급액", v: won(total) },
          { n: "하한액", em: "최저임금 80%", v: won(low) },
          { n: "상한액", em: "2026년", v: won(MC.unemployment.capDaily) }
        ],
        note: note,
        noteType: capHit || floorHit ? "info" : "good",
        share: { line: "가입 " + months + "개월 · " + days + "일분", label: "1일 구직급여" }
      });
    }
  };

  /* ---------------------------------------------------------------
     4) 퇴직금
     --------------------------------------------------------------- */
  var severance = {
    calc: function () {
      var start = $("#start").value, end = $("#end").value;
      var s = start ? new Date(start + "T00:00:00") : null;
      var e = end ? new Date(end + "T00:00:00") : null;
      var days = (s && e && e >= s) ? Math.round((e - s) / 86400000) + 1 : 0;
      var years = days / 365;
      var months3 = Math.round(days > 0 ? 91.25 : 91.25);
      /* 최근 3개월 일수: 퇴사일 포함 3개월 */
      if (e) {
        var back = new Date(e.getTime()); back.setMonth(back.getMonth() - 3);
        months3 = Math.max(1, Math.round((e - back) / 86400000) + 1);
      }
      var pay3 = num($("#pay3"));
      var bonus = num($("#bonus"));
      var leave = num($("#annualLeave"));
      var bonus3 = bonus * 3 / 12, leave3 = leave * 3 / 12;
      var total3 = pay3 + bonus3 + leave3;
      var dailyAvg = months3 > 0 ? total3 / months3 : 0;
      var eligibleHours = !($("#under15") && $("#under15").checked);
      var eligible = days >= 365 && eligibleHours;
      var pay = eligible ? dailyAvg * 30 * days / 365 : 0;
      var st = severanceTax(pay, years);
      var tax = Math.floor(st.tax / 10) * 10, local = Math.floor(st.local / 10) * 10;
      var net = pay - tax - local;

      var y = Math.floor(years), m = Math.floor((years - y) * 12);
      var note, noteType;
      if (!eligibleHours) {
        note = "1주 소정근로시간이 <b>15시간 미만</b>이면 퇴직금 지급 대상이 아니에요.";
        noteType = "warn";
      } else if (days < 365) {
        note = "재직기간이 <b>1년 미만</b>(" + days + "일)이라 퇴직금이 발생하지 않아요. 1년 이상 계속 근무해야 합니다.";
        noteType = "warn";
      } else {
        note = "퇴직금은 <b>퇴직일부터 14일 이내</b>에 지급해야 해요. IRP로 받으면 세금이 나중으로 미뤄집니다(과세이연).";
        noteType = "info";
      }

      renderResult({
        title: "예상 퇴직금(세전)",
        amount: pay,
        sub: "재직 " + fmt(days) + "일(" + y + "년 " + m + "개월) · 1일 평균임금 " + won(dailyAvg),
        pairs: [
          { label: "예상 퇴직소득세", value: won(tax + local) },
          { label: "예상 실수령", value: won(Math.max(0, net)) }
        ],
        segments: pay > 0 ? [{ label: "실수령", value: Math.max(0, net) }, { label: "퇴직소득세", value: tax + local }] : [],
        rows: [
          { n: "최근 3개월 급여", em: months3 + "일", v: won(pay3) },
          { n: "상여금 3개월분", em: "연간×3/12", v: won(bonus3) },
          { n: "연차수당 3개월분", em: "연간×3/12", v: won(leave3) },
          { n: "1일 평균임금", v: won(dailyAvg) },
          { n: "퇴직금(세전)", em: "평균임금×30×재직일수/365", v: won(pay), total: true },
          { n: "퇴직소득세", v: "−" + won(tax) },
          { n: "지방소득세", v: "−" + won(local) },
          { n: "예상 실수령", v: won(Math.max(0, net)) }
        ],
        note: note,
        noteType: noteType,
        share: { line: "재직 " + fmt(days) + "일 · 1일 평균임금 " + fmt(dailyAvg) + "원", label: "퇴직금" }
      });
    }
  };

  /* ---------------------------------------------------------------
     5) 내 지원금 자격 테스트
     --------------------------------------------------------------- */
  var jobType = "none"; /* none | part | full */
  var assetsLevel = 0;  /* 0:1억미만 1:1~2.4억 2:2.4~4억 3:4~5억 4:5억이상 */
  var assetsValue = [50000000, 200000000, 320000000, 450000000, 600000000];

  var benefits = {
    calc: function () {
      var assetsSel = $("#assets");
      if (assetsSel) assetsLevel = Number(assetsSel.value || 0);
      var age = clamp(num($("#age")) || 0, 14, 99);
      var region = Number(($("#region") || {}).value || 0);
      var hh = clamp(Number(($("#household") || {}).value || 1), 1, 6);
      var income = num($("#income"));
      var rent = num($("#rent"));
      var med = median(hh);
      var youth = age <= MC.knup.youthAgeMax;
      var assets = assetsValue[assetsLevel];

      /* --- 주거급여 --- */
      var hLimit = med * MC.housing.ratio;
      var livingLimit = med * MC.housing.living;
      var rentCap = MC.housing.rentCap[hh][clamp(region, 0, 3)];
      var actualRent = rent > 0 ? rent : rentCap;
      var selfPay = Math.max(0, income - livingLimit) * 0.3;
      var housingOk = income <= hLimit;
      var housingAmt = housingOk ? Math.max(10000, Math.min(rentCap, actualRent) - selfPay) : 0;
      if (housingOk && housingAmt > Math.min(rentCap, actualRent)) housingAmt = Math.max(10000, Math.min(rentCap, actualRent));

      /* --- 국민취업지원제도 --- */
      var t1Limit = med * (youth ? MC.knup.type1.youthIncomeRatio : MC.knup.type1.incomeRatio);
      var t1Asset = youth ? MC.knup.type1.youthAsset : MC.knup.type1.asset;
      var t2Limit = youth ? Infinity : med * MC.knup.type2.midIncomeRatio;
      var ageOk = age >= MC.knup.type1.ageMin && age <= MC.knup.type1.ageMax;
      var knupStatus = "no", knupAmt = 0, knupText = "";
      if (jobType === "none" && ageOk && income <= t1Limit && assets <= t1Asset) {
        knupStatus = "ok";
        knupAmt = MC.knup.allowance * MC.knup.months;
        knupText = "1유형 구직촉진수당 월 " + fmt(MC.knup.allowance) + "원 × " + MC.knup.months + "개월";
      } else if (jobType === "none" && ageOk && income <= t2Limit) {
        knupStatus = "maybe";
        knupAmt = 350000;
        knupText = "2유형 취업활동비용 최대 35만원(참여수당·참여장려수당)";
      } else if (jobType === "part" && ageOk && income <= t2Limit) {
        knupStatus = "maybe";
        knupAmt = 350000;
        knupText = "2유형 참여는 구직급여 수급 종료 후 가능 · 최대 35만원";
      } else if (ageOk && youth) {
        knupStatus = "maybe";
        knupText = "청년 2유형은 소득·재산과 관계없이 신청할 수 있어요";
      } else {
        knupText = ageOk ? "가구 소득이 기준을 넘어 1유형은 어려워요" : "만 15~69세만 신청할 수 있어요";
      }

      /* --- 근로장려금 --- */
      var annual = income * 12;
      var type = hh === 1 ? "single" : "singleParent";
      var eitc = jobType === "none" ? 0 : eitcAmount(annual, type, assets);
      var eitcOk = eitc > 0;

      /* --- 합계 --- */
      var monthlyTotal = housingAmt + (knupStatus === "ok" ? MC.knup.allowance : 0) + (eitc > 0 ? eitc / 12 : 0);
      var onceTotal = (knupStatus === "ok" ? knupAmt : 0) + (knupStatus === "maybe" ? knupAmt : 0) + eitc;

      /* --- 카드 --- */
      var cards = [];
      cards.push({
        name: "🏠 주거급여(임차급여)",
        status: housingOk ? "ok" : "no",
        badge: housingOk ? "대상 가능" : "소득 초과",
        money: housingOk ? "월 최대 " + won(housingAmt) : "—",
        lines: [
          "선정기준: 소득인정액 " + won(hLimit) + " 이하 (" + hh + "인 가구 중위 48%)",
          "내 소득인정액(추정): " + won(income) + (housingOk ? " → 기준 이내" : " → 기준 초과"),
          "기준임대료 상한: " + won(rentCap) + " (" + REGION[clamp(region, 0, 3)] + " " + hh + "인)",
          housingOk ? "자기부담 " + won(selfPay) + " 차감 후 예상액" : "소득이 기준을 넘어 대상이 아니에요"
        ]
      });
      cards.push({
        name: "🧭 국민취업지원제도",
        status: knupStatus,
        badge: knupStatus === "ok" ? "대상 가능" : knupStatus === "maybe" ? "조건부" : "해당 없음",
        money: knupStatus === "ok" ? "월 " + won(MC.knup.allowance) + " × 6개월" : knupStatus === "maybe" ? "최대 35만원" : "—",
        lines: [
          "1유형 소득기준: " + won(t1Limit) + " 이하, 재산 " + eok(t1Asset) + " 이하",
          knupText,
          "취업 후 6개월·12개월 근속 시 취업성공수당 최대 150만원"
        ]
      });
      cards.push({
        name: "💸 근로장려금",
        status: eitcOk ? "ok" : jobType === "none" ? "no" : "no",
        badge: eitcOk ? "대상 가능" : jobType === "none" ? "근로소득 없음" : "소득 초과",
        money: eitcOk ? "연 " + won(eitc) : "—",
        lines: [
          (hh === 1 ? "단독가구" : "홑벌이 가구(가정)") + " 기준 · 연 소득 " + won(annual),
          "소득기준: " + eok(hh === 1 ? MC.eitc.single.income : MC.eitc.singleParent.income) + " 미만",
          eitcOk ? "월 환산 약 " + won(eitc / 12) + " · 5월 신청" : (jobType === "none" ? "근로소득이 있어야 신청할 수 있어요" : "연 소득이 기준을 넘었어요")
        ]
      });

      renderResult({
        title: "예상 월 지원액 합계",
        amount: monthlyTotal,
        sub: "해당 가능 " + cards.filter(function (c) { return c.status === "ok"; }).length + "개 제도 · 1회성·연간 지원 별도",
        pairs: [
          { label: "연 환산 지원액", value: won(monthlyTotal * 12) },
          { label: "6개월·연간 합계", value: won(onceTotal) }
        ],
        segments: [
          { label: "주거급여", value: housingAmt },
          { label: "구직촉진수당(월)", value: knupStatus === "ok" ? MC.knup.allowance : 0 },
          { label: "근로장려금(월환산)", value: eitc / 12 }
        ],
        rows: [
          { n: "주거급여(임차)", v: housingAmt ? won(housingAmt) : "해당 없음" },
          { n: "구직촉진수당", em: "월 60만원×6개월", v: knupStatus === "ok" ? "월 " + won(MC.knup.allowance) : "해당 없음" },
          { n: "근로장려금", em: "연 지급", v: eitc ? won(eitc) : "해당 없음" },
          { n: "월 합계", v: won(monthlyTotal), total: true }
        ],
        note: "주거급여는 실제 월세·재산에 따라, 국민취업지원제도는 취업경험·예산에 따라 달라져요. 신청 전 <b>복지로·고용24</b>에서 모의계산을 해보세요.",
        noteType: "info",
        share: { line: hh + "인 가구 · 월 소득 " + fmt(income) + "원 · " + REGION[clamp(region, 0, 3)], label: "월 지원액" }
      });

      var list = $("#grantList");
      if (list) {
        list.innerHTML = cards.map(function (c) {
          return '<article class="grant"><span class="badge badge-' + c.status + '">' + c.badge + "</span>" +
            "<h3>" + c.name + "</h3><div class=\"g-money\">" + c.money + "</div><ul>" +
            c.lines.map(function (l) { return "<li>" + l + "</li>"; }).join("") + "</ul></article>";
        }).join("");
      }
    }
  };

  var CALCS = { weekly: weekly, salary: salary, unemployment: unemployment, severance: severance, benefits: benefits };

  /* ---------------------------------------------------------------
     입력 · URL · 공유
     --------------------------------------------------------------- */
  function bindMoney() {
    $$("input[data-money]").forEach(function (el) {
      var paint = function () {
        var d = el.value.replace(/[^\d]/g, "");
        el.value = d === "" ? "" : nf.format(Math.min(Number(d), 1000000000000));
      };
      el.addEventListener("input", paint);
      paint();
    });
  }

  function currentParams() {
    var p = new URLSearchParams();
    $$("[data-param]").forEach(function (el) {
      if (el.classList.contains("seg")) {
        var on = $('[aria-pressed="true"]', el);
        if (on) p.set(el.dataset.param, on.dataset.val);
      } else if (el.type === "checkbox") {
        p.set(el.dataset.param, el.checked ? "1" : "0");
      } else {
        p.set(el.dataset.param, el.type === "date" ? String(el.value || "") : String(el.value || "").replace(/[^\d.-]/g, ""));
      }
    });
    return p;
  }

  function restoreParams() {
    var q = new URLSearchParams(location.search);
    if (!q.toString()) return;
    $$("[data-param]").forEach(function (el) {
      if (!q.has(el.dataset.param)) return;
      var v = q.get(el.dataset.param);
      if (el.classList.contains("seg")) {
        var btn = $('[data-val="' + v + '"]', el);
        if (btn) $$("button", el).forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
      } else if (el.type === "checkbox") {
        el.checked = v === "1";
      } else if (el.tagName === "SELECT") {
        el.value = v;
      } else if (el.type === "date") {
        el.value = v;
      } else {
        el.value = v;
        if (el.hasAttribute("data-money")) el.value = nf.format(Number(String(v).replace(/[^\d]/g, "")) || 0);
      }
    });
    if (q.get("mode") === "monthly" || q.get("mode") === "annual") {
      salaryMode = q.get("mode");
      $$("#salaryMode button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.val === salaryMode ? "true" : "false"); });
    }
    if (q.get("emp")) {
      empType = q.get("emp");
      $$("#empType button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.val === empType ? "true" : "false"); });
    }
    if (q.get("job")) {
      jobType = q.get("job");
      $$("#jobType button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.val === jobType ? "true" : "false"); });
    }
    if (q.get("assets")) {
      assetsLevel = Number(q.get("assets"));
      $$("#assets button").forEach(function (b) { b.setAttribute("aria-pressed", Number(b.dataset.val) === assetsLevel ? "true" : "false"); });
    }
  }

  var urlTimer = null;
  function syncURL() {
    if (!window.history || !history.replaceState) return;
    clearTimeout(urlTimer);
    urlTimer = setTimeout(function () {
      var p = currentParams();
      if (document.querySelector("#salaryMode")) p.set("mode", salaryMode);
      if (document.querySelector("#empType")) p.set("emp", empType);
      if (document.querySelector("#jobType")) p.set("job", jobType);
      if (document.querySelector("#assets")) p.set("assets", String(assetsLevel));
      var qs = p.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    }, 400);
  }

  function shareText() {
    if (!last) return "";
    var lines = [last.title + " " + won(last.amount)];
    lines.push(last.sub || "");
    (last.pairs || []).forEach(function (p) { lines.push("· " + p.label + ": " + p.value); });
    lines.push("2026년 기준 · 머니체크");
    return lines.filter(Boolean).join("\n");
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCard() {
    var c = $("#shareCanvas");
    if (!c || !last) return null;
    var W = c.width, H = c.height, g = c.getContext("2d");
    g.clearRect(0, 0, W, H);
    var bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#0B1220");
    bg.addColorStop(0.55, "#132A55");
    bg.addColorStop(1, "#1E3A8A");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    g.strokeStyle = "rgba(56,189,248,.18)";
    g.lineWidth = 2;
    for (var i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(W - 60, -60, 300 + i * 90, 0, Math.PI * 2);
      g.stroke();
    }
    var glow = g.createRadialGradient(140, 90, 10, 140, 90, 460);
    glow.addColorStop(0, "rgba(56,189,248,.35)");
    glow.addColorStop(1, "rgba(56,189,248,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);

    /* 로고 */
    g.fillStyle = "#22D3EE";
    g.beginPath(); g.arc(96, 100, 30, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#08111F"; g.lineWidth = 8; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath(); g.moveTo(83, 101); g.lineTo(93, 111); g.lineTo(112, 89); g.stroke();

    g.fillStyle = "#ffffff";
    g.font = '900 40px Manrope,"Noto Sans KR",sans-serif';
    g.fillText("머니체크", 146, 114);
    g.fillStyle = "rgba(195,216,242,.85)";
    g.font = '800 18px Manrope,"Noto Sans KR",sans-serif';
    g.fillText("MONEYCHECK · 2026", 146, 140);

    g.fillStyle = "rgba(255,255,255,.10)";
    roundRect(g, W - 232, 74, 156, 48, 24); g.fill();
    g.fillStyle = "#7DD3FC";
    g.font = '800 22px Manrope,"Noto Sans KR",sans-serif';
    g.fillText("2026 기준", W - 206, 106);

    g.fillStyle = "#7DD3FC";
    g.font = '800 28px Manrope,"Noto Sans KR",sans-serif';
    g.fillText(last.title, 96, 250);

    g.fillStyle = "#ffffff";
    g.font = '900 108px Manrope,"Noto Sans KR",sans-serif';
    g.fillText(fmt(last.amount) + "원", 96, 372);

    g.fillStyle = "rgba(195,216,242,.95)";
    g.font = '600 30px Manrope,"Noto Sans KR",sans-serif';
    var sub = (last.sub || "").replace(/\s+/g, " ");
    g.fillText(sub.length > 34 ? sub.slice(0, 34) + "…" : sub, 96, 424);

    /* rows */
    var rows = (last.rows || []).filter(function (r) { return !r.total; }).slice(0, 5);
    var y = 500;
    rows.forEach(function (r) {
      g.fillStyle = "rgba(255,255,255,.07)";
      roundRect(g, 96, y, W - 192, 78, 16); g.fill();
      g.fillStyle = "rgba(195,216,242,.9)";
      g.font = '700 26px Manrope,"Noto Sans KR",sans-serif';
      g.fillText(r.n, 124, y + 50);
      g.fillStyle = "#ffffff";
      g.font = '900 30px Manrope,"Noto Sans KR",sans-serif';
      g.textAlign = "right";
      g.fillText(String(r.v), W - 124, y + 50);
      g.textAlign = "left";
      y += 94;
    });

    g.fillStyle = "rgba(255,255,255,.12)";
    g.fillRect(96, H - 168, W - 192, 1);
    g.fillStyle = "#7DD3FC";
    g.font = '800 24px Manrope,"Noto Sans KR",sans-serif';
    g.fillText((last.share && last.share.line) || "", 96, H - 118);
    g.fillStyle = "rgba(195,216,242,.8)";
    g.font = '700 22px Manrope,"Noto Sans KR",sans-serif';
    g.fillText(MC.site.replace(/^https?:\/\//, "") + " · 2026년 기준 · 실제 금액과 다를 수 있어요", 96, H - 76);
    return c;
  }

  function flash(msg) {
    var s = $("#shareStatus");
    if (!s) return;
    s.textContent = msg;
    clearTimeout(flash._t);
    flash._t = setTimeout(function () { s.textContent = ""; }, 3200);
  }

  function bindActions() {
    var save = $("#saveImage");
    if (save) save.addEventListener("click", function () {
      var c = drawCard();
      if (!c) return;
      var name = "머니체크-" + (document.querySelector("main").dataset.calc || "result") + "-2026.png";
      c.toBlob(function (b) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        flash("결과 이미지를 저장했어요 (PNG)");
      }, "image/png");
    });

    var copy = $("#copyText");
    if (copy) copy.addEventListener("click", function () {
      var text = shareText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { flash("결과를 복사했어요"); },
          function () { flash("복사가 막혔어요. 링크 복사를 이용해 주세요"); });
      } else flash("이 브라우저에서는 복사가 지원되지 않아요");
    });

    var link = $("#copyLink");
    if (link) link.addEventListener("click", function () {
      var url = location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { flash("이 결과의 링크를 복사했어요"); },
          function () { flash("복사가 막혔어요"); });
      } else flash("이 브라우저에서는 복사가 지원되지 않아요");
    });

    var native = $("#shareNative");
    if (native && navigator.share) {
      native.hidden = false;
      native.addEventListener("click", function () {
        navigator.share({ title: document.title, text: shareText(), url: location.href }).catch(function () { });
      });
    }
  }

  function init() {
    var main = $("main[data-calc]");
    if (!main) return;
    var calc = CALCS[main.dataset.calc];
    if (!calc) return;

    bindMoney();
    restoreParams();

    $$(".seg").forEach(function (g) {
      g.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-val]");
        if (!b) return;
        $$("button", g).forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        if (g.id === "salaryMode") salaryMode = b.dataset.val;
        if (g.id === "empType") empType = b.dataset.val;
        if (g.id === "jobType") jobType = b.dataset.val;
        if (g.id === "assets") assetsLevel = Number(b.dataset.val);
        run();
      });
    });

    function run() {
      try { calc.calc(); syncURL(); }
      catch (err) { if (window.console) console.error("[moneycheck]", err); }
    }

    var form = $("#calcForm");
    if (form) {
      form.addEventListener("input", run);
      form.addEventListener("change", run);
      form.addEventListener("submit", function (e) { e.preventDefault(); run(); });
    }
    $$("#salaryMode, #empType, #jobType, #assets").forEach(function (g) { });

    bindActions();
    run();
    document.body.classList.add("ready");

    /* 글꼴이 준비되면 공유 카드용 캔버스를 미리 그려 둔다 */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { drawCard(); });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
