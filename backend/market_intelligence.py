"""Unified Reza Trader 5.0 market research engine. No order execution."""
from datetime import datetime, timezone
import math, time, requests

NEWS_URL="https://api.gdeltproject.org/api/v2/doc/doc"
CAL_URL="https://showmytrades.com/api/public/calendar/v1"
CACHE={}
POS=("rally","surge","gain","rise","bullish","beat","inflow","approval","easing","cuts")
NEG=("fall","drop","crash","decline","bearish","miss","outflow","ban","war","sanction","hike","selloff")


def cached(key, ttl, loader):
    now=time.time(); item=CACHE.get(key)
    if item and now-item["at"]<ttl: return item["value"]
    value=loader(); CACHE[key]={"at":now,"value":value}; return value


def ema(v,p):
    if len(v)<p:return None
    a=2/(p+1); x=sum(v[:p])/p
    for z in v[p:]:x=a*z+(1-a)*x
    return x


def rsi(v,p=14):
    if len(v)<=p:return None
    d=[v[i]-v[i-1] for i in range(1,len(v))]
    g=sum(max(x,0) for x in d[-p:])/p
    l=sum(max(-x,0) for x in d[-p:])/p
    return 50.0 if g==0 and l==0 else 100.0 if l==0 else 100-100/(1+g/l)


def atr(c,p=14):
    tr=[max(c[i]["high"]-c[i]["low"],abs(c[i]["high"]-c[i-1]["close"]),abs(c[i]["low"]-c[i-1]["close"])) for i in range(1,len(c))]
    return sum(tr[-p:])/p if len(tr)>=p else None


def macd(v):
    if len(v)<35:return None
    line=[]
    for i in range(len(v)):
        a,b=ema(v[:i+1],12),ema(v[:i+1],26)
        if a is not None and b is not None:line.append(a-b)
    if len(line)<10:return None
    sig=ema(line,9); prev=ema(line[:-1],9)
    return {"line":line[-1],"signal":sig,"histogram":line[-1]-sig,
            "previous_histogram":line[-2]-prev if prev is not None else None}


def bollinger(v,p=20):
    if len(v)<p:return None
    w=v[-p:]; m=sum(w)/p; sd=math.sqrt(sum((x-m)**2 for x in w)/p)
    return {"middle":m,"upper":m+2*sd,"lower":m-2*sd,
            "bandwidth_pct":4*sd/m*100 if m else None}


def adx(c,p=14):
    if len(c)<2*p+1:return None
    plus=[]; minus=[]; trs=[]
    for i in range(1,len(c)):
        up=c[i]["high"]-c[i-1]["high"]; dn=c[i-1]["low"]-c[i]["low"]
        plus.append(up if up>dn and up>0 else 0)
        minus.append(dn if dn>up and dn>0 else 0)
        trs.append(max(c[i]["high"]-c[i]["low"],abs(c[i]["high"]-c[i-1]["close"]),abs(c[i]["low"]-c[i-1]["close"])))
    dx=[]
    for i in range(p-1,len(trs)):
        t=sum(trs[i-p+1:i+1])
        if not t:dx.append(0);continue
        a=100*sum(plus[i-p+1:i+1])/t; b=100*sum(minus[i-p+1:i+1])/t
        dx.append(100*abs(a-b)/(a+b) if a+b else 0)
    return sum(dx[-p:])/p if len(dx)>=p else None


def candle_pattern(c):
    if len(c)<3:return "نامشخص"
    a,b=c[-2],c[-1]; ao,ac=a["open"],a["close"]; o,h,l,x=b["open"],b["high"],b["low"],b["close"]
    body=abs(x-o); span=max(h-l,1e-12); up=h-max(o,x); low=min(o,x)-l
    if ac<ao and x>o and o<=ac and x>=ao:return "پوشای صعودی"
    if ac>ao and x<o and o>=ac and x<=ao:return "پوشای نزولی"
    if body/span<.1 and low/span>.55:return "چکش/پین‌بار با سایه پایینی"
    if body/span<.1 and up/span>.55:return "پین‌بار با سایه بالایی"
    if body/span>.8:return "کندل قدرتمند صعودی" if x>o else "کندل قدرتمند نزولی"
    return "الگوی برگشتی مشخصی نیست"


def technical(c):
    if len(c)<55:raise ValueError("حداقل ۵۵ کندل بسته‌شده لازم است")
    v=[x["close"] for x in c]; h=[x["high"] for x in c]; l=[x["low"] for x in c]; last=v[-1]
    e9,e20,e50,e200=(ema(v,p) for p in (9,20,50,200))
    rr=rsi(v); aa=atr(c); mm=macd(v); bb=bollinger(v); dx=adx(c)
    score=0; why=[]
    if e20 and e50:
        if last>e20>e50:score+=2;why.append("روند صعودی EMA20/50")
        elif last<e20<e50:score-=2;why.append("روند نزولی EMA20/50")
        elif last>e20:score+=1;why.append("قیمت بالای EMA20")
        elif last<e20:score-=1;why.append("قیمت زیر EMA20")
    if e200:
        score+=1 if last>e200 else -1;why.append("بالای EMA200" if last>e200 else "زیر EMA200")
    if rr is not None:
        if 52<=rr<=68:score+=1;why.append("مومنتوم RSI مثبت")
        elif 32<=rr<48:score-=1;why.append("مومنتوم RSI منفی")
        elif rr>=75:why.append("RSI اشباع خرید")
        elif rr<=25:why.append("RSI اشباع فروش")
    if mm:
        score+=1 if mm["histogram"]>0 else -1 if mm["histogram"]<0 else 0
        why.append("MACD مثبت" if mm["histogram"]>0 else "MACD منفی")
    if last>max(h[-21:-1]):score+=1;why.append("شکست سقف ۲۰ کندل")
    elif last<min(l[-21:-1]):score-=1;why.append("شکست کف ۲۰ کندل")
    if dx is not None:why.append("قدرت روند ADX بالا" if dx>=25 else "بازار کم‌روند" if dx<18 else "قدرت روند متوسط")
    stoch=None
    if len(c)>=17:
        hh=max(h[-14:]);ll=min(l[-14:]);k=50 if hh==ll else 100*(last-ll)/(hh-ll)
        stoch={"k":k}
    direction="BULLISH" if score>=3 else "BEARISH" if score<=-3 else "NEUTRAL"
    ph=max(h[-21:-1]);pl=min(l[-21:-1]);pivot=(h[-2]+l[-2]+v[-2])/3
    sh,sl=max(h[-100:]),min(l[-100:]); fib={str(z):sh-(sh-sl)*z for z in (.236,.382,.5,.618,.786)} if sh>sl else {}
    vols=[float(x.get("volume") or 0) for x in c];vol=None
    if any(vols):
        avg=sum(vols[-21:-1])/max(1,len(vols[-21:-1]));vol={"last":vols[-1],"average20":avg,"relative":vols[-1]/avg if avg else None}
    return {"direction":direction,"score":score,"last_price":last,"ema9":e9,"ema20":e20,"ema50":e50,"ema200":e200,
      "rsi14":round(rr,2) if rr is not None else None,"macd":mm,"bollinger":bb,"adx14":round(dx,2) if dx is not None else None,
      "stochastic":stoch,"atr14":aa,"support_20":pl,"resistance_20":ph,"pivot":pivot,"fibonacci_100bar":fib,
      "candle_pattern":candle_pattern(c),"volume":vol,"last_candle_time":c[-1].get("datetime"),"reasons":why}


def news_query(s):
    return {"XAUUSD":"gold bullion XAUUSD Federal Reserve dollar","EURUSD":"euro dollar ECB Federal Reserve",
      "GBPUSD":"British pound Bank of England","USDJPY":"yen dollar Bank of Japan",
      "BTCUSD":"Bitcoin BTC cryptocurrency ETF regulation","ETHUSD":"Ethereum ETH cryptocurrency ETF",
      "BNBUSD":"Binance BNB cryptocurrency","SOLUSD":"Solana cryptocurrency","XRPUSD":"XRP Ripple cryptocurrency",
      "TONUSD":"Toncoin cryptocurrency"}.get(s,s+" financial markets")


def news(s):
    def load():
        r=requests.get(NEWS_URL,params={"query":news_query(s),"mode":"ArtList","format":"json","maxrecords":15,"sort":"DateDesc","timespan":"24h"},timeout=12,headers={"User-Agent":"RezaTrader/5.0"})
        r.raise_for_status(); items=[];p=n=0
        for x in r.json().get("articles",[])[:15]:
            title=str(x.get("title") or "").strip(); t=title.lower()
            a=sum(w in t for w in POS);b=sum(w in t for w in NEG);p+=a;n+=b
            items.append({"title":title,"source":x.get("domain"),"url":x.get("url"),"published_at":x.get("seendate"),
                          "sentiment_hint":"positive" if a>b else "negative" if b>a else "mixed_or_unknown"})
        net=p-n
        return {"provider":"GDELT","window":"24h","fetched_at":datetime.now(timezone.utc).isoformat(),"article_count":len(items),
          "sentiment_hint_score":net,"sentiment":"BULLISH" if net>=2 else "BEARISH" if net<=-2 else "MIXED","articles":items,
          "limitations":"احساس تیترها واژه‌محور است و اثر واقعی خبر را به‌تنهایی مشخص نمی‌کند."}
    return cached("news:"+s,600,load)


def currencies(s):
    supported = {"USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"}
    if s == "XAUUSD" or s.endswith("USD") and s[:3] not in supported:
        return ["USD"]
    if len(s) == 6 and s[:3] in supported and s[3:] in supported:
        return [s[:3], s[3:]]
    return ["USD"]


def calendar(s):
    cc=",".join(currencies(s))
    def load():
        r=requests.get(CAL_URL,params={"currency":cc,"impact":"high,medium","days":3,"format":"json"},timeout=12,headers={"User-Agent":"RezaTrader/5.0"})
        r.raise_for_status(); payload=r.json();now=int(payload.get("server_time") or time.time());events=[];active=[]
        for e in payload.get("events",[]):
            ts=int(e.get("ts") or 0);impact=str(e.get("impact") or "low").lower();mins=(ts-now)/60
            hot=-30<=mins<=30 if impact=="high" else -15<=mins<=15
            row={"timestamp":ts,"time":e.get("time"),"currency":e.get("currency"),"impact":impact,"title":e.get("title"),
              "forecast":e.get("forecast"),"previous":e.get("previous"),"actual":e.get("actual"),"status":e.get("status"),
              "confidence":e.get("confidence"),"minutes_to_event":round(mins,1),"risk_window_active":hot}
            events.append(row)
            if hot:active.append(row)
        events.sort(key=lambda x: (x["timestamp"] < now, abs(x["timestamp"] - now)))
        return {"provider":"ShowMyTrades Economic Calendar","attribution":payload.get("attribution"),"server_time":now,
          "generated_at":payload.get("generated_at"),"currencies":cc.split(","),"events":events[:30],
          "active_risk_events":active,"trade_pause_recommended":bool(active),
          "coverage_note":"تقویم ۹ ارز اصلی را پوشش می‌دهد و همه رویدادهای اختصاصی دارایی‌ها را ندارد."}
    return cached("calendar:"+cc,300,load)


def corr(a,b):
    n=min(len(a),len(b),60)
    if n<20:return None
    x=[a[i]/a[i-1]-1 for i in range(len(a)-n+1,len(a)) if a[i-1]]
    y=[b[i]/b[i-1]-1 for i in range(len(b)-n+1,len(b)) if b[i-1]]
    n=min(len(x),len(y));x=x[-n:];y=y[-n:]
    if n<20:return None
    mx=sum(x)/n;my=sum(y)/n
    vx=sum((z-mx)**2 for z in x);vy=sum((z-my)**2 for z in y)
    return round(sum((u-mx)*(v-my) for u,v in zip(x,y))/math.sqrt(vx*vy),3) if vx and vy else None


def cross_market(s,loader):
    peers={"XAUUSD":["EURUSD","USDJPY"],"BTCUSD":["ETHUSD"],"ETHUSD":["BTCUSD"],"EURUSD":["XAUUSD"],"GBPUSD":["EURUSD"],"USDJPY":["XAUUSD"]}.get(s,[])
    out=[];base=None
    for peer in peers:
        try:
            if base is None:base=[x["close"] for x in loader(s,"1h",80)]
            other=[x["close"] for x in loader(peer,"1h",80)]
            c=corr(base,other)
            out.append({"symbol":peer,"correlation_1h":c,"interpretation":"همبستگی مثبت" if c is not None and c>.35 else "همبستگی منفی" if c is not None and c<-.35 else "رابطه ضعیف/نامشخص"})
        except Exception:out.append({"symbol":peer,"correlation_1h":None,"interpretation":"داده کافی نیست"})
    return out


def build_intelligence(symbol,loader):
    s=symbol.upper().replace("/","");tf={};errors={}
    for interval in ("5min","15min","1h","4h"):
        try:
            ttl={"5min":300,"15min":900,"1h":3600,"4h":14400}[interval]
            tf[interval]=cached("technical:"+s+":"+interval,ttl,
                lambda: technical(loader(s,interval,220 if interval=="1h" else 100)))
        except Exception as e:tf[interval]=None;errors[interval]=str(getattr(e,"detail","داده تایم‌فریم در دسترس نیست"))
    try:n=news(s)
    except Exception:n={"provider":"GDELT","sentiment":"UNAVAILABLE","article_count":0,"articles":[],"sentiment_hint_score":0,"error":"خبر دریافت نشد؛ نبود خبر فرض نمی‌شود."}
    try:cal=calendar(s)
    except Exception:cal={"provider":"ShowMyTrades Economic Calendar","events":[],"active_risk_events":[],"trade_pause_recommended":False,"status":"UNAVAILABLE","error":"تقویم دریافت نشد؛ نبود داده به معنی نبود رویداد نیست."}
    cross=cached("cross:"+s,900,lambda: cross_market(s,loader))
    valid=[x for x in tf.values() if x];score=sum(max(-6,min(6,x["score"])) for x in valid)+max(-2,min(2,int(n.get("sentiment_hint_score",0))))
    bias="BULLISH" if score>=4 else "BEARISH" if score<=-4 else "NEUTRAL"
    agree=len(valid)==4 and len({x["direction"] for x in valid})==1
    ref=tf.get("1h") or tf.get("15min") or (valid[0] if valid else None)
    levels=None
    if ref and ref.get("atr14") and bias!="NEUTRAL":
        p=ref["last_price"];d=1 if bias=="BULLISH" else -1;a=ref["atr14"]
        levels={"reference_entry":p,"stop_loss_scenario":p-d*1.5*a,"target_1":p+d*1.5*a,"target_2":p+d*2.5*a,"basis":"ATR14 تایم‌فریم مرجع؛ سناریو، نه سفارش"}
    pause=bool(cal.get("trade_pause_recommended"));calendar_unknown=cal.get("status")=="UNAVAILABLE";reasons=[]
    if not valid:reasons.append("داده کندلی کافی نیست")
    if not agree:reasons.append("تایم‌فریم‌ها هم‌جهت نیستند")
    if pause:reasons.append("رویداد اقتصادی مهم در پنجره ریسک")
    if calendar_unknown:reasons.append("تقویم اقتصادی در دسترس نیست؛ سیگنال باید متوقف بماند")
    if n.get("sentiment") not in ("MIXED","UNAVAILABLE",bias):reasons.append("جهت تیتر خبر با تمایل کلی هم‌خوان نیست")
    if not n.get("article_count"):reasons.append("خبر قابل‌دریافت نیست")
    return {"engine_version":"5.0.0","symbol":s,"generated_at":datetime.now(timezone.utc).isoformat(),
      "directional_bias":bias,"directional_score":score,"score_scale":"heuristic score, not probability",
      "timeframes":tf,"news":n,"economic_calendar":cal,"cross_market":cross,"scenario_levels":levels,
      "trade_filter":{"allow_research_signal":bool(valid) and agree and not pause and not calendar_unknown,"live_orders":False,"news_pause":pause,"calendar_unavailable":calendar_unknown,"reasons":reasons},
      "timeframe_agreement":agree,"data_errors":errors,
      "important_warning":"امتیاز جهت‌دار، احتمال آماری کالیبره‌شده نیست. پیش‌بینی قطعی وجود ندارد و قیمت این منبع ممکن است با بروکر متفاوت باشد.",
      "live_orders":False}
