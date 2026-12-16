// Shared behavior: mobile menu, hero video control, scroll reveals, count-up, parallax.
const burger=document.getElementById('burger'),nav=document.getElementById('nav');
if(burger)burger.onclick=()=>nav.classList.toggle('open');

const heroV=document.getElementById('heroVideo'),pb=document.getElementById('pause');
if(heroV&&pb)pb.onclick=()=>{const off=!heroV.paused;off?heroV.pause():heroV.play();pb.classList.toggle('off',off);pb.setAttribute('aria-label',off?'Play video':'Pause video')};

const fmt=(el,v)=>{el.textContent=(el.dataset.pre||'')+v+(el.dataset.suf||'')};
const io=new IntersectionObserver(es=>es.forEach(e=>{
  if(!e.isIntersecting)return;
  e.target.classList.add('in');io.unobserve(e.target);
  e.target.querySelectorAll('[data-to]').forEach(el=>{
    const to=+el.dataset.to,st=performance.now();
    (function s(n){const k=Math.min((n-st)/1400,1);fmt(el,Math.round(to*(1-Math.pow(1-k,3))));if(k<1)requestAnimationFrame(s)})(st);
  });
}),{threshold:.2});
document.querySelectorAll('.rv,.reveal').forEach(el=>io.observe(el));

const pars=[...document.querySelectorAll('[data-par]')],h1=document.querySelector('.hero h1');
function onScroll(){
  if(h1)h1.style.transform=`translateY(${scrollY*.12}px)`;
  pars.forEach(im=>{const r=im.parentElement.getBoundingClientRect();im.style.translate=`0 ${(r.top+r.height/2-innerHeight/2)*-.07}px`});
}
addEventListener('scroll',onScroll,{passive:true});onScroll();

// Admin sign-in: credentials are checked by the Apps Script (not in this file); data loads only after sign-in.
const BASTION_ADMIN_ENDPOINT='https://script.google.com/macros/s/AKfycbx-5JAkwXLPn2lSf8S6YmUPRGSe6agOHyMK9cB9wwMdCgqHth16wcEjSkdfMlWqdK8SwA/exec';
// Client Login pop-up. Officers and Society administrators only; the server
// decides what each account may administer.
(function(){
  const m=document.createElement('div');m.className='modal';m.id='loginModal';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','loginTitle');
  m.innerHTML=`<div class="modal-card"><button class="modal-x" id="loginX" aria-label="Close"></button>
    <p class="login-kicker" id="loginKicker">BASTION INVESTMENT SOCIETY</p>
    <h2 id="loginTitle" style="margin-bottom:22px">Client Login</h2>
    <form id="loginForm">
      <label for="loginUser">Username</label>
      <input type="text" name="u" id="loginUser" autocomplete="username" required>
      <label for="loginPassword">Password</label>
      <input type="password" name="p" id="loginPassword" autocomplete="current-password" required>
      <button class="enter" type="submit">Sign in</button>
      <div class="login-err" id="loginErr" role="alert"></div>
    </form>
    </div>`;
  document.body.appendChild(m);
  let apiPromise;
  const loadApi=()=>apiPromise||(apiPromise=new Promise((resolve,reject)=>{
    if(window.portalApi){resolve(window.portalApi);return}
    const script=document.createElement('script');script.src='/portal/api.js';script.onload=()=>resolve(window.portalApi);script.onerror=()=>{apiPromise=null;reject(new Error('Could not reach the server. Try again.'))};document.head.appendChild(script);
  }));
  const open=()=>{m.classList.add('open');document.getElementById('loginErr').textContent='';setTimeout(()=>document.getElementById('loginUser').focus(),30)};
  const close=()=>m.classList.remove('open');
  document.querySelectorAll('#loginBtn').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();open()}));
  document.getElementById('loginX').onclick=close;
  m.addEventListener('mousedown',e=>{if(e.target===m)close()});
  addEventListener('keydown',e=>{if(e.key==='Escape')close()});
  try{localStorage.removeItem('bastionMasterDevice')}catch(x){}
  document.getElementById('loginForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=e.target,err=document.getElementById('loginErr'),btn=f.querySelector('.enter');
    const user=f.u.value.trim(),pass=f.p.value;
    if(!user||!pass){err.textContent='Enter your username and password.';return}
    btn.disabled=true;err.textContent='Signing in...';
    try{
      const api=await loadApi();const d=await api.request('clientLogin',{username:user,password:pass});
      api.setToken(d.token);location.href='/portal/';return;
    }catch(x){err.textContent=x.message||'We could not reach the server. Try again.'}
    btn.disabled=false;
  });
})();

// Apply button above the footer on every page (not on the application or admin pages).
(function(){
  if(/^\/(application|admin)/.test(location.pathname))return;
  const f=document.querySelector('footer');
  if(!f||document.querySelector('.apply-band'))return;
  const s=document.createElement('section');
  s.className='apply-band';
  s.innerHTML='<a class="apply-band-btn" href="/application.html">Apply</a>';
  f.parentNode.insertBefore(s,f);
})();

