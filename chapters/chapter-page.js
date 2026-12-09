(() => {
  const key = document.body.dataset.chapter;
  const chapter = window.BASTION_CHAPTERS && window.BASTION_CHAPTERS[key];
  const root = document.getElementById('chapter-root');
  if (!chapter || !root) return;

  document.title = chapter.name + ' Chapter | Bastion Investment Society';
  const credit = chapter.credit;
  const license = credit.licenseUrl
    ? '<a href="' + credit.licenseUrl + '">' + credit.license + '</a>'
    : credit.license;
  const PRESIDENTS = {"harvard":{"name":"Daniel Adibi","url":"https://www.linkedin.com/in/daniel-adibi-05885a239/","photo":"/media/people/daniel-adibi.jpg"},"penn":{"name":"Ethan Wind","url":"https://www.linkedin.com/in/ethanwind/","photo":"data:image/jpeg;base64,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"},"columbia":{"name":"Lela DiCrescenzo","url":"https://www.linkedin.com/in/lela-dicrescenzo-b72959371/","photo":"/media/people/lela-dicrescenzo.jpg"},"princeton":{"name":"Luke Pierce","url":"https://www.linkedin.com/in/luke-w-pierce/","photo":"/media/people/luke-pierce.jpg"},"dartmouth":{"name":"Maura O&rsquo;Scannlain","url":"https://www.linkedin.com/in/maura-o-scannlain-110106396/","photo":"/media/people/maura-oscannlain.jpg"},"yale":{"name":"Mikaela Gee","url":"https://www.linkedin.com/in/mikaela-gee-6885b628a/","photo":"/media/people/mikaela-gee.jpg"},"brown":{"name":"Noah Saphier","photo":"/api/portal?photo=b572a79d-b4de-4799-82ad-e8e0420f2f65.jpg"},"cornell":{"name":"Sisi Xu","url":"https://www.linkedin.com/in/sisixu08/","photo":"/media/people/sisi-xu.jpg"}};
  const pres = PRESIDENTS[key];
  const presCard = pres
    ? '<a class="pc" href="' + pres.url + '" target="_blank" rel="noopener"><h3>' + pres.name + '</h3><p class="pt">Campus President</p>' + (pres.photo ? '<div class="ph pic"><img src="' + pres.photo + '" alt="' + pres.name + '" loading="lazy"></div>' : '<div class="ph"><span></span></div>') + '</a>'
    : '';
  const ph = '<div class="ph" aria-label="Portrait placeholder"><span></span></div>';
  const card = (p) => {
    const inner = '<h3>' + p.name + '</h3>' + (p.role ? '<p class="pt">' + p.role + '</p>' : '') +
      (p.photo ? '<div class="ph pic"><img src="' + p.photo + '" alt="' + p.name + '" loading="lazy"></div>' : ph);
    return p.url ? '<a class="pc" href="' + p.url + '" target="_blank" rel="noopener">' + inner + '</a>' : '<article class="pc">' + inner + '</article>';
  };
  const VP_ROLES = ['Vice President of Internal Affairs', 'Vice President of External Affairs', 'Vice President of Community Outreach'];
  const OFFICERS = {"yale":{"Vice President of Internal Affairs":{"name":"Alana Gould","url":"https://www.linkedin.com/in/alana-gould-86bb57343/","photo":"/media/people/alana-gould.jpg"}},"columbia":{"Vice President of External Affairs":{"name":"Fateh Arif Kerimli","url":"https://www.linkedin.com/in/fateh-arif-kerimli/","photo":"/media/people/fateh-arif-kerimli.jpg","suffix":" &amp; Co-Founder"},"Vice President of Community Outreach":{"name":"Hugo Eechaute","url":"https://www.linkedin.com/in/hugoeechaute/","photo":"/media/people/hugo-eechaute.jpg"},"Vice President of Internal Affairs":{"name":"Sophia Kalochoritis","url":"https://www.linkedin.com/in/skalochoritis/","photo":"/media/people/sophia-kalochoritis.jpg"}},"penn":{"Vice President of External Affairs":{"name":"James Horangic","url":"https://www.linkedin.com/in/james-horangic-314026364/","photo":"/media/people/james-horangic.jpg"}},"dartmouth":{"Vice President of External Affairs":{"name":"Josephine Lombardi"},"Vice President of Internal Affairs":{"name":"Karen Park","url":"https://www.linkedin.com/in/jiminkarenpark/","photo":"/media/people/karen-park.jpg"}}};
  const officers = presCard + VP_ROLES.map((role) => { const o = (OFFICERS[key] || {})[role]; return o ? card(Object.assign({}, o, { role: role + (o.suffix || '') })) : ''; }).join('');
  const interviewing = key !== 'penn' && key !== 'columbia';
  const MEMBERS = {"penn":[{"name":"Adam Polzien","role":"Portfolio Manager, Equities: Industrials","url":"https://www.linkedin.com/in/adam-polzien-0a29a1262/","photo":"/media/people/adam-polzien.jpg"},{"name":"Albert Armin","role":"Head of Risk","url":"https://www.linkedin.com/in/albert-armin-07110026b/","photo":"/media/people/albert-armin.jpg"},{"name":"Alessandro Cecchini","role":"Associate Portfolio Manager, Equities: Tech","url":"https://www.linkedin.com/in/a-cecchini/","photo":"/media/people/alessandro-cecchini.jpg"},{"name":"Arna Rakhimbergenova","role":"Portfolio Manager, Energy &amp; Infrastructure","url":"https://www.linkedin.com/in/arnusikon/","photo":"/media/people/arna-rakhimbergenova.jpg"},{"name":"Asher Wan","role":"Portfolio Manager, Equities: Financials","url":"https://www.linkedin.com/in/asherwan/","photo":"/media/people/asher-wan.jpg"},{"name":"David Bratucu","role":"Co-Founder &amp; Chief Investment Officer","url":"https://www.linkedin.com/in/david-bratucu/","photo":"/media/people/david-bratucu.jpg"},{"name":"Giacomo Maffre","role":"Head of Portfolio Analytics","url":"https://www.linkedin.com/in/giacomo-maffre/","photo":"/media/people/giacomo-maffre.jpg?v=2"},{"name":"Rasmus Suonio","role":"Head of Trading &amp; Execution","url":"https://www.linkedin.com/in/rasmus-suonio/","photo":"/media/people/rasmus-suonio.jpg"},{"name":"Ryan Watach","role":"Portfolio Manager, Venture Capital","url":"https://www.linkedin.com/in/ryan-watach/","photo":"/media/people/ryan-watach.jpg"},{"name":"Stanley Yang","role":"Associate Portfolio Manager, Venture Capital","url":"https://www.linkedin.com/in/stanley-yang-933652369/","photo":"/media/people/stanley-yang.jpg"},{"name":"Yi An","role":"Analyst","photo":"/media/people/yi-an.jpg"}],"columbia":[{"name":"Aituar Kurmambay","role":"Associate Portfolio Manager, Global Quantitative Strategies","url":"https://www.linkedin.com/in/aituar-kurmambay-4238bb3a1/","photo":"/media/people/aituar-kurmambay.jpg"},{"name":"Amelie Piergentili","role":"Analyst, Equities: Tech","url":"https://www.linkedin.com/in/amelie-piergentili-b832072a5/","photo":"/media/people/amelie-piergentili.jpg"},{"name":"Andrew Watcharananan","role":"Portfolio Manager, Global Quantitative Strategies","url":"https://www.linkedin.com/in/andrew-watcharananan-627aa9348/","photo":"/media/people/andrew-watcharananan.jpg"},{"name":"Aura Ackerman Sandoval","role":"Analyst, Fixed Income","url":"https://www.linkedin.com/in/aura-ackerman-sandoval-3507b33ba/","photo":"/media/people/aura-ackerman-sandoval.jpg"},{"name":"Dean Karuhadej","role":"Associate Portfolio Manager, Global Quantitative Strategies","url":"https://www.linkedin.com/in/varis-karuhadej-542616330/","photo":"/media/people/dean-karuhadej.jpg"},{"name":"Manuel Trelles","role":"Associate Portfolio Manager, Fixed Income","url":"https://www.linkedin.com/in/manuel-trelles-a559a437a/","photo":"/media/people/manuel-trelles.jpg"},{"name":"Paul du Pontavice","role":"Associate Portfolio Manager, Energy &amp; Infrastructure","url":"https://www.linkedin.com/in/paul-du-pontavice/","photo":"/media/people/paul-du-pontavice.jpg"},{"name":"Pavani Rhoads","role":"Portfolio Manager, Real Estate","url":"https://www.linkedin.com/in/pavani-rhoads-0348582a5/","photo":"/media/people/pavani-rhoads.jpg"}],"harvard":[{"name":"Buhlebenkosi Mhlongo","role":"Associate Portfolio Manager, Equities: Retail","url":"https://www.linkedin.com/in/buhlebenkosi-mhlongo-895285361/","photo":"/media/people/buhlebenkosi-mhlongo.jpg"},{"name":"Ryan Casey","role":"Associate Portfolio Manager, Global Quantitative Strategies","url":"https://www.linkedin.com/in/ryancasey-/","photo":"/media/people/ryan-casey.jpg"}],"yale":[{"name":"Johnny Guo","role":"Associate Portfolio Manager, Global Quantitative Strategies","url":"https://www.linkedin.com/in/johnny-guo-212bb22a5/","photo":"/media/people/johnny-guo.jpg"},{"name":"Joshua King","role":"Analyst, Equities: Financials","url":"https://www.linkedin.com/in/joshuaking8/","photo":"/media/people/joshua-king.jpg"},{"name":"Kristin Chen","role":"Analyst, Real Estate","url":"https://www.linkedin.com/in/kristin-chen-b797a840b/","photo":"/media/people/kristin-chen.jpg"}],"princeton":[{"name":"Krish Bharwani","role":"Analyst, Equities: Financials","url":"https://www.linkedin.com/in/krish-bharwani-aa0626313/"}],"dartmouth":[{"name":"Vaibhav Rastogi","role":"Analyst, Energy &amp; Infrastructure","photo":"/media/people/vaibhav-rastogi.jpg"}],"cornell":[{"name":"Yuvan de Chassey","role":"Analyst, Equities: Industrials","url":"https://www.linkedin.com/in/yuvan-de-buretel-de-chassey/","photo":"/media/people/yuvan-de-chassey.jpg"}]};
  const memberList = (MEMBERS[key] || []).filter((m) => m.name !== 'First Last');
  const members = memberList.map(card).join('');

  const SCHOOL_COLORS = {
    harvard: ['#A51C30', '#1E1E1E'], yale: ['#00356B', '#978D85'], princeton: ['#EE7F2D', '#1E1E1E'],
    penn: ['#990000', '#011F5B'], columbia: ['#B9D9EB', '#1D4F91'], brown: ['#ED1C24', '#4E3629'],
    cornell: ['#B31B1B', '#222222'], dartmouth: ['#00693E', '#00693E']
  };
  const sc = SCHOOL_COLORS[key] || ['#1646b8', '#0a2166'];
  document.body.style.setProperty('--school', sc[0]);
  document.body.style.setProperty('--school-2', sc[1]);
  // Heading colors from each school's identity: [main heading, second line / subheadings]
  const SCHOOL_TEXT = {
    harvard: ['#A51C30', '#1E1E1E'], yale: ['#00356B', '#978D85'], princeton: ['#1E1E1E', '#E0701C'],
    penn: ['#011F5B', '#990000'], columbia: ['#1D4F91', '#1D4F91'], brown: ['#4E3629', '#ED1C24'],
    cornell: ['#B31B1B', '#222222'], dartmouth: ['#00693E', '#00693E']
  };
  const st = SCHOOL_TEXT[key] || ['#0a2166', '#1646b8'];
  document.body.style.setProperty('--school-text', st[0]);
  document.body.style.setProperty('--school-text-2', st[1]);
  root.innerHTML = [
    '<header>',
      '<a class="logo" href="/"><img src="/media/logo.png" alt="">BASTION<span class="tag">Investment Society</span></a>',
      '<nav id="nav"><a href="/">Our Purpose</a><a href="/what-we-do">Our Goals</a><a href="/our-fund">Our Fund</a><div class="dd"><a href="/chapters" class="ddt on" aria-haspopup="true">Our Team</a><div class="ddm"><a href="/chapters" class="on">School Chapter</a><a href="/investment-team">Research Teams</a><a href="/investment-board">Investment Board</a></div></div></nav>',
      '<a class="login" href="#" id="loginBtn">Client Login</a>',
      '<button class="burger" id="burger" aria-label="Menu"></button>',
    '</header>',
    '<main class="chapter-page">',
      '<section class="chapter-hero" aria-labelledby="chapter-title">',
        '<div class="chapter-wrap chapter-hero-inner">',
          '<div class="chapter-hero-copy">',
            '<div class="chapter-breadcrumb"><a href="/chapters/">School Chapter</a><span aria-hidden="true">/</span><span>' + chapter.name + '</span></div>',
            '<img class="chapter-hero-crest" src="' + chapter.crest + '" alt="' + chapter.name + ' crest">',
            '<h1 id="chapter-title">' + chapter.name + '</h1>',
            '<p class="chapter-location">' + chapter.location + '</p>',
            (chapter.intro ? '<p class="chapter-hero-description">' + chapter.intro + '</p>' : ''),
          '</div>',
          '<figure class="chapter-hero-photo" style="--photo-position:' + chapter.photoPosition + '">',
            '<img src="' + chapter.photo + '" alt="' + chapter.landmark + ' at ' + chapter.name + '" fetchpriority="high">',
          '</figure>',
        '</div>',
      '</section>',
      '<section class="chapter-navy">',
        '<div class="chapter-wrap chapter-navy-inner">',
          '<h2>Want to join?<em>How to apply.</em></h2>',
          '<p>Apply on the <a href="/application">application page</a>, or contact your campus president.</p>',
        '</div>',
      '</section>',
      '<section class="pgroup chapter-officials" id="officials">',
        '<div class="chapter-wrap">',
          '<h2>Chapter Officials</h2>',
          (interviewing ? '<p class="chapter-interviewing">This chapter is still in the interview process. We are currently deciding leadership roles and will share the full team soon.</p>' : ''),
          (officers ? '<div class="pgrid">' + officers + '</div>' : ''),
        '</div>',
      '</section>',
      !members ? '' : '<section class="pgroup chapter-officials chapter-members" id="members">',
        !members ? '' : '<div class="chapter-wrap">',
          !members ? '' : '<h2>Chapter Members</h2>',
          !members ? '' : '<div class="pgrid">' + members + '</div>',
        !members ? '' : '</div>',
      !members ? '' : '</section>',
      '<section class="pgroup alt chapter-activity">',
        '<div class="chapter-wrap">',
          '<h2>What We Are Up To</h2>',
          '<p>This chapter is currently under development during Thanksgiving break. Please come back at the start of the spring semester.</p>',
        '</div>',
      '</section>',
    '</main>',
    '<footer>',
      '<div class="row">',
        '<img src="/media/logo-white.png" alt="Bastion">',
        '<nav><a href="/">Our Purpose</a><a href="/what-we-do">Our Goals</a><a href="/our-fund">Our Fund</a><a href="/chapters">Our Team</a></nav>',
      '</div>',
      '<div class="fsoc"><a href="https://www.linkedin.com/company/bastion-investment-society/" target="_blank" rel="noopener" aria-label="LinkedIn"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.5h4V21H3zM9.5 9.5h3.8v1.6h.06c.53-1 1.83-2.06 3.77-2.06 4.03 0 4.77 2.65 4.77 6.1V21h-4v-5.1c0-1.22-.02-2.78-1.7-2.78-1.7 0-1.96 1.33-1.96 2.7V21h-4z"/></svg></a><a href="https://www.instagram.com/bastioninvestmentsociety/" target="_blank" rel="noopener" aria-label="Instagram"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 2.2c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.72 3.72 0 0 1-1.38-.9 3.72 3.72 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.21 15.58 2.2 15.2 2.2 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.42 2.21 8.8 2.2 12 2.2zm0 4.86a4.94 4.94 0 1 0 0 9.88 4.94 4.94 0 0 0 0-9.88zm0 8.15a3.21 3.21 0 1 1 0-6.42 3.21 3.21 0 0 1 0 6.42zm5.14-9.5a1.15 1.15 0 1 0 0 2.3 1.15 1.15 0 0 0 0-2.3z"/></svg></a><a href="mailto:bastioninvestmentsociety@gmail.com" aria-label="Email"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" d="M3 5.5h18v13H3z"/><path fill="none" stroke="currentColor" stroke-width="1.8" d="M3.5 6l8.5 7 8.5-7"/></svg></a></div>',
      '<p>Bastion Investment Society is an independent organization made up of students, mentors, and partners. It is not affiliated with, sponsored by, or endorsed by Harvard, Yale, Princeton, the University of Pennsylvania, Columbia, Brown, Cornell, Dartmouth, or any other university. We do not provide investment advice on this website. This site has not been reviewed by those universities, and they are not responsible for viewers\' investment decisions.</p>',
      '<p style="margin-top:14px">Please contact <a href="mailto:bastioninvestmentsociety@gmail.com">bastioninvestmentsociety@gmail.com</a> for more information.</p>',
    '</footer>'
  ].join('');
  if (location.hash === '#officials') {
    const go = () => { const el = document.getElementById('officials'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120); };
    requestAnimationFrame(go); window.addEventListener('load', go);
  }
})();
