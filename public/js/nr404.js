(function(){
  var root=document.getElementById('nr404');if(!root)return;
  var C=window.NR404||{};var L=C.lang==='ru'?'ru':'en';
  var T={
    en:{h1:"Somebody whacked this page.",p:"No body. No page. No witnesses. Let's get you back home.",ask:"Ask Vincent again",luck:"Push your luck",home:"Take me home",kase:"Open the briefcase",meter:"Vincent's rage meter",lost:"Lost visitors today:",gone:"Hey! Come back here!",back:"I saw that.",
      lines:["Last seen getting on a baht bus. Paid 10 baht. Never came back.","This page is sleeping with the fishes. Somewhere in Jomtien.","Probably on a visa run to Laos.","The developer? He's lying low in Cambodia.","Lost it in a beer bar on Soi Buakhao. Again.","It rented a jet ski on Koh Larn. Now it owes 30,000 baht for a scratch.","You want the page? It'll cost you a Royale with cheese."],
      answers:["I told you, man. I ain't seen no page.","This ain't a baht bus, kid. You can't just jump on and off.","Click me one more time. I dare you.","Keep clicking and you'll be the next 404.","You click like a tourist on Beach Road. Lost and sunburned.","The page owed money. Now the page is gone.","Even the jet ski guys don't scam this hard. Stop clicking.","In Pattaya nobody asks questions. Except you.","You know what a 404 is in Pattaya? Same same. But different.","Listen, kid. I don't do tours.","Every click is 20 baht. You owe me {BAHT} baht already.","You still here? Even the page left faster than you.","Looking for something in Pattaya at night? Not this page, buddy.","Mr. Wolf is on his way. And he's not happy.","Go home. Seriously. Before I start liking you."],
      kaseLines:["Nope. Not the page. Just a lot of gold light.","You really thought the page was in here?","Some things are none of your business.","It's Marsellus's. Close it. Now."],
      typeLines:["Typing won't bring it back.","Are you writing a complaint? Cute.","Keyboard warrior, huh?"],
      idle:"Still here? Even Vincent went for a smoke."},
    ru:{h1:"Эту страницу кто-то заказал.",p:"Ни тела, ни страницы, ни свидетелей. Давай вернём тебя домой.",ask:"Спросить Винсента",luck:"Испытать удачу",home:"Домой",kase:"Открыть кейс",meter:"Ярость Винсента",lost:"Потерялись сегодня:",gone:"Эй! Вернись!",back:"Я всё видел.",
      lines:["Последний раз её видели в баат-басе. Заплатила 10 бат и не вернулась.","Эта страница спит с рыбами. Где-то в Джомтьене.","Наверное, уехала на визаран в Лаос.","Разработчик? Залёг на дно в Камбодже.","Потеряли её в баре на Сой Буакхао. Опять.","Взяла гидроцикл на Ко Лане. Теперь должна 30 000 бат за царапину.","Хочешь страницу? С тебя «Роял чизбургер»."],
      answers:["Говорю же, не видел я никакой страницы.","Это тебе не баат-бас, малыш. Нельзя прыгать туда-сюда.","Нажми ещё раз. Ну давай.","Продолжишь кликать — станешь следующим 404.","Кликаешь как турист на Бич-роуд. Потерянный и обгоревший.","Страница была должна. Теперь страницы нет.","Даже ребята с гидроциклами так не разводят. Хватит кликать.","В Паттайе никто не задаёт вопросов. Кроме тебя.","Знаешь, что такое 404 в Паттайе? Same same. But different.","Слушай, малыш, я экскурсий не провожу.","Каждый клик — 20 бат. Ты мне уже должен {BAHT} бат.","Ты ещё здесь? Даже страница ушла быстрее тебя.","Ищешь что-то в Паттайе ночью? Только не эту страницу, приятель.","Мистер Вульф уже едет. И он не в духе.","Иди домой. Серьёзно. Пока ты мне не начал нравиться."],
      kaseLines:["Нет. Не страница. Просто много золотого света.","Ты правда думал, что страница здесь?","Есть вещи, которые тебя не касаются.","Это кейс Марселласа. Закрой. Сейчас же."],
      typeLines:["Печатанием её не вернёшь.","Жалобу пишешь? Мило.","Диванный воин, да?"],
      idle:"Ты ещё здесь? Даже Винсент вышел покурить."}
  }[L];
  var RE={
    en:{lines:["This page sold out faster than a sea-view unit at pre-launch.","The page moved to a better unit. Higher floor. Sea view.","Last seen signing a 30-year lease. Never came back.","This page is still under construction. Completion: Q4. Which year? Nobody knows.","Even the show room looks more real than this page.","Somebody paid the booking fee for this page. Then ghosted the agent.","This page had a guaranteed 7% rental return. Guaranteed to disappear.","You want the page? It'll cost you a Royale with cheese."],
      answers:["I told you, man. I ain't seen no page.","You want the page or the price list? Pick one.","That unit is sold. This page too.","Booking fee is non-refundable. So are my answers.","Click again and the price goes up 5%.","Sea view? From the 3rd floor? Sure, if you stand on the fridge.","Freehold, leasehold, no-hold. This page is gone.","Talk to my agent. He's on WhatsApp. He's typing...","Price list updated. Again. While you were clicking.","Payment plan: 30% now, 70% when you find the page.","Keep clicking and you'll be the next 404.","Go home. Seriously. Before the price goes up."]},
    ru:{lines:["Эта страница ушла быстрее, чем юнит с видом на море на старте продаж.","Страница переехала в юнит получше. Этаж выше. Вид на море.","Последний раз её видели, когда она подписывала лизхолд на 30 лет. Не вернулась.","Страница ещё строится. Сдача в Q4. Какого года? Никто не знает.","Даже шоу-рум выглядит реальнее этой страницы.","Кто-то внёс бронь за эту страницу. И перестал отвечать агенту.","У этой страницы была гарантированная доходность 7%. Гарантированно исчезла.","Хочешь страницу? С тебя «Роял чизбургер»."],
      answers:["Говорю же, не видел я никакой страницы.","Тебе страницу или прайс-лист? Выбирай одно.","Этот юнит продан. Эта страница тоже.","Бронь не возвращается. Мои ответы тоже.","Нажмёшь ещё раз — цена вырастет на 5%.","Вид на море? С 3-го этажа? Конечно, если встать на холодильник.","Фрихолд, лизхолд, нихолд. Страницы нет.","Говори с моим агентом. Он в WhatsApp. Печатает...","Прайс обновили. Опять. Пока ты кликал.","План рассрочки: 30% сейчас, 70% когда найдёшь страницу.","Продолжишь кликать — станешь следующим 404.","Иди домой. Серьёзно. Пока цена не выросла."]}
  };
  if(C.theme==='re'){T.lines=RE[L].lines;T.answers=RE[L].answers;}
  // realgoodwin.com theme: resale + rentals agency in Pattaya since 2014
  var RG={
    en:{lines:["This page got rented out. 12-month contract. No early exit.","Last seen at a viewing in Jomtien. Said it would think about it. Never called back.","The owner took this page off the market. Then put it back. Then took it off again.","This page sold fully furnished. Even the URL went with it.","Deposit: two months. Page: zero.","It moved to a pool villa in Huay Yai. No signal out there.","On the market since 2014. Finally sold. Just now. Sorry.","You want the page? It'll cost you a Royale with cheese."],
      answers:["I told you, man. I ain't seen no page.","That condo is sold. This page too.","You want the page or the rental? Pick one.","Price is negotiable. My answers are not.","Two months deposit, one month in advance. Still no page.","Sea view? Partial. If you lean out of the window.","Foreign quota, Thai quota, no quota. This page is gone.","Talk to my agent. She's on LINE. She's typing...","The owner just raised the price. While you were clicking.","Click again and the rent goes up {BAHT} baht.","Keep clicking and you'll be the next 404.","Go home. Seriously. A thousand other listings are waiting."]},
    ru:{lines:["Эту страницу сдали. Контракт на 12 месяцев. Досрочно не съехать.","Последний раз её видели на показе в Джомтьене. Сказала, что подумает. Не перезвонила.","Собственник снял страницу с продажи. Потом выставил. Потом снова снял.","Страницу продали с мебелью. Даже URL забрали.","Депозит: два месяца. Страница: ноль.","Переехала на виллу с бассейном в Хуай Яй. Связи там нет.","Продавалась с 2014 года. Наконец купили. Только что. Сорри.","Хочешь страницу? С тебя «Роял чизбургер»."],
      answers:["Говорю же, не видел я никакой страницы.","Этот кондо продан. Эта страница тоже.","Тебе страницу или аренду? Выбирай одно.","Цена обсуждается. Мои ответы нет.","Два месяца депозит, месяц вперёд. А страницы всё нет.","Вид на море? Частичный. Если высунуться из окна.","Иностранная квота, тайская квота, никакой квоты. Страницы нет.","Говори с моим агентом. Она в LINE. Печатает...","Собственник только что поднял цену. Пока ты кликал.","Нажмёшь ещё раз, и аренда вырастет на {BAHT} бат.","Продолжишь кликать — станешь следующим 404.","Иди домой. Серьёзно. Тебя ждёт ещё тысяча объектов."]}
  };
  if(C.theme==='rg'){T.lines=RG[L].lines;T.answers=RG[L].answers;}
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  var links=(C.links||[]).map(function(l){return '<a href="'+esc(l[1])+'">'+esc(l[0])+'</a>';}).join('');
  var vid=C.video||'RqJVa0fl01w';
  root.innerHTML='<div class="nr404__bg"><iframe src="https://www.youtube.com/embed/'+vid+'?autoplay=1&mute=1&loop=1&playlist='+vid+'&controls=0&disablekb=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3" title="" allow="autoplay; encrypted-media" tabindex="-1" aria-hidden="true"></iframe></div>'+
    '<div class="nr404__card">'+
    '<a class="nr404__logo" href="'+esc(C.home||'/')+'">'+esc(C.name||location.hostname)+'</a>'+
    '<div class="nr404__num" id="nr404num"><span class="d">4</span><span class="d z">0</span><span class="d">4</span></div>'+
    '<h1 class="nr404__h1">'+esc(T.h1)+'</h1><p class="nr404__p">'+esc(T.p)+'</p>'+
    '<div class="nr404__btns"><button type="button" class="nr404__btn nr404__btn_ask" id="nr404ask">'+esc(T.ask)+'</button>'+
    '<a class="nr404__btn nr404__btn_home" href="'+esc(C.home||'/')+'">'+esc(T.home)+'</a>'+
    '<button type="button" class="nr404__case" id="nr404case" title="'+esc(T.kase)+'" aria-label="'+esc(T.kase)+'"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><rect x="3" y="7.5" width="18" height="12" rx="2"/><path d="M9 7.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2"/><path d="M3 12.5h18"/><rect x="10.5" y="11" width="3" height="3" rx=".6"/></svg></button></div>'+
    (links?'<nav class="nr404__links">'+links+'</nav>':'')+
    '<div class="nr404__meter"><span class="nr404__lbl">'+esc(T.meter)+'</span><span class="nr404__pct" id="nr404pct">30%</span></div>'+
    '<div class="nr404__bar" id="nr404bar"><div class="nr404__fill" id="nr404fill"></div><div class="nr404__ticks"></div></div>'+
    '<div class="nr404__lost">'+esc(T.lost)+' <span id="nr404lost">1009</span></div>'+
    '<div class="nr404__by"><a href="https://netrunners.dev?utm_source=client_404" target="_blank" rel="noopener">404 by Netrunners</a></div>'+
    '</div><div class="nr404__subs" id="nr404subs" aria-live="polite"><span id="nr404sub">'+esc(T.lines[0])+'</span></div>';
  var $=function(id){return document.getElementById(id);};
  var subs=$('nr404subs'),sub=$('nr404sub'),pct=$('nr404pct'),bar=$('nr404bar'),fill=$('nr404fill'),ask=$('nr404ask'),
      kase=$('nr404case'),lost=$('nr404lost'),num=$('nr404num'),card=root.querySelector('.nr404__card');
  var lines=T.lines,answers=T.answers;
  var i=0,a=0,c=0,t=0,clicks=0,level=30,timer=null,resume=null,swapT=null,glowT=null,popT=null;
  function sizeGrad(){fill.style.backgroundSize=bar.clientWidth+'px 100%';}
  sizeGrad();window.addEventListener('resize',sizeGrad);
  function setLevel(){
    fill.style.width=level+'%';
    pct.classList.toggle('is-mid',level>=50&&level<90);
    pct.classList.toggle('is-hot',level>=90);
    pct.textContent=level+'%';
    if(level>=100){bar.classList.add('is-max');card.classList.add('is-max');ask.textContent=T.luck;}
    clearTimeout(popT);pct.classList.add('is-pop');popT=setTimeout(function(){pct.classList.remove('is-pop');},150);
  }
  function show(s){clearTimeout(swapT);subs.classList.add('is-hidden');swapT=setTimeout(function(){sub.textContent=s;subs.classList.remove('is-hidden');},300);}
  function next(){i=(i+1)%lines.length;show(lines[i]);}
  function dur(s,min){return Math.min(10000,Math.max(min||5000,3000+s.length*70));}
  function start(){clearTimeout(timer);timer=setTimeout(function(){next();start();},dur(lines[i]));}
  function say(s){clearTimeout(timer);clearTimeout(resume);show(s);resume=setTimeout(function(){next();start();},dur(s,6000));}
  function shake(){card.classList.remove('is-shake');void card.offsetWidth;card.classList.add('is-shake');}
  var lostN=1009,flashT=null;
  function bump(){lostN++;lost.textContent=String(lostN);clearTimeout(flashT);lost.classList.add('is-flash');flashT=setTimeout(function(){lost.classList.remove('is-flash');},350);}
  (function tick(){setTimeout(function(){bump();tick();},8000+Math.random()*7000);})();
  ask.addEventListener('click',function(){
    clicks++;say(answers[a].replace('{BAHT}',String(clicks*20)));a=(a+1)%answers.length;
    shake();level=Math.min(100,level+10);setLevel();bump();
  });
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var flying=false,digits=num.querySelectorAll('.d');
  num.addEventListener('click',function(){
    if(flying)return;flying=true;
    if(reduce){num.classList.add('is-blink');setTimeout(function(){num.classList.remove('is-blink');flying=false;},1000);return;}
    Array.prototype.forEach.call(digits,function(d,k){
      var dx=(k-1)*140+(Math.random()*120-60),dy=-(60+Math.random()*120)*(Math.random()<.5?1:-1),rot=(Math.random()*540-270);
      d.style.transform='translate('+Math.round(dx)+'px,'+Math.round(dy)+'px) rotate('+Math.round(rot)+'deg)';d.style.opacity='.85';
    });
    setTimeout(function(){Array.prototype.forEach.call(digits,function(d){d.style.transform='';d.style.opacity='';});setTimeout(function(){flying=false;},650);},1600);
  });
  kase.addEventListener('click',function(){
    say(T.kaseLines[c]);c=(c+1)%T.kaseLines.length;
    clearTimeout(glowT);kase.classList.add('is-glow');glowT=setTimeout(function(){kase.classList.remove('is-glow');},1000);
  });
  var lastType=0;
  document.addEventListener('keydown',function(e){
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if(!e.key||e.key.length!==1||!/[a-zа-яё]/i.test(e.key))return;
    var tag=(e.target&&e.target.tagName)||'';if(tag==='INPUT'||tag==='TEXTAREA')return;
    var now=Date.now();if(now-lastType<5000)return;lastType=now;
    say(T.typeLines[t]);t=(t+1)%T.typeLines.length;
  });
  var baseTitle=document.title,titleT=null;
  document.addEventListener('visibilitychange',function(){
    clearTimeout(titleT);
    if(document.hidden){document.title=T.gone;}else{document.title=T.back;titleT=setTimeout(function(){document.title=baseTitle;},2000);}
  });
  var idleDone=false,idleT=null;
  function resetIdle(){if(idleDone)return;clearTimeout(idleT);idleT=setTimeout(function(){idleDone=true;say(T.idle);},20000);}
  ['mousemove','mousedown','touchstart','keydown','scroll','wheel'].forEach(function(ev){window.addEventListener(ev,resetIdle,{passive:true});});
  resetIdle();start();
})();
