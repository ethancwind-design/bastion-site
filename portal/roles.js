// Shared vocabulary for the student portal.
//
// The portal backend is deployed as a separate Vercel project and cannot
// import from the website, so portal/service/api/portal.js carries a copy of
// these lists. Change them in both places, or the server will reject values
// the form offers. tools/check-roles.mjs fails if the two drift apart.

(function (root, factory) {
  const value = factory();
  if (typeof module === 'object' && module.exports) module.exports = value;
  else root.BASTION_ROLES = value;
})(typeof self !== 'undefined' ? self : this, function () {
  // A member's standing in their chapter. Drives admin scope: the three
  // leadership roles administer their own school, the rest do not.
  const CHAPTER_ROLES = [
    { value: 'president', label: 'President', admin: true },
    { value: 'vp-internal', label: 'Vice President of Internal Affairs', admin: true },
    { value: 'vp-external', label: 'Vice President of External Affairs', admin: true },
    { value: 'vp-outreach', label: 'Vice President of Community Outreach', admin: true },
    { value: 'member', label: 'Analyst', admin: false }
  ];

  // A member's standing on their research committee.
  const INVESTOR_ROLES = [
    { value: 'pm', label: 'Portfolio Manager' },
    { value: 'apm', label: 'Associate Portfolio Manager' },
    { value: 'member', label: 'Analyst' }
  ];

  const SCHOOLS = [
    { value: 'harvard', label: 'Harvard University' },
    { value: 'yale', label: 'Yale University' },
    { value: 'princeton', label: 'Princeton University' },
    { value: 'penn', label: 'University of Pennsylvania' },
    { value: 'columbia', label: 'Columbia University' },
    { value: 'brown', label: 'Brown University' },
    { value: 'cornell', label: 'Cornell University' },
    { value: 'dartmouth', label: 'Dartmouth College' }
  ];

  const COMMITTEES = [
    { value: 'energy', label: 'Energy' },
    { value: 'materials', label: 'Materials' },
    { value: 'industrials', label: 'Industrials' },
    { value: 'consumer-discretionary', label: 'Consumer Discretionary' },
    { value: 'consumer-staples', label: 'Consumer Staples' },
    { value: 'health-care', label: 'Health Care' },
    { value: 'financials', label: 'Financials' },
    { value: 'information-technology', label: 'Information Technology' },
    { value: 'communication-services', label: 'Communication Services' },
    { value: 'utilities', label: 'Utilities' },
    { value: 'real-estate', label: 'Real Estate' },
    { value: 'emerging-markets', label: 'Emerging Markets' }
  ];

  // Responsibilities are derived from the chapter role rather than typed in,
  // so every president at every school carries the same brief. The
  // responsibilities page renders this same table.
  const RESPONSIBILITIES = {
    'president': [
      'Represent the chapter to the Society and to the university.',
      'Run chapter meetings and set the term calendar.',
      'Approve new member applications for the chapter.',
      'Keep the chapter roster and officer list current in the portal.'
    ],
    'vp-internal': [
      'Run member education and the curriculum for the chapter.',
      'Track deliverable completion and follow up on overdue work.',
      'Maintain attendance and member standing records.',
      'Stand in for the president when they are unavailable.'
    ],
    'vp-external': [
      'Own relationships with sponsors, alumni, and partner firms.',
      'Arrange treks, speakers, and recruiting events for the chapter.',
      'Coordinate with the Society on cross-chapter partnerships.'
    ],
    'vp-outreach': [
      'Run recruiting and interest events on campus.',
      'Manage the chapter’s presence on social channels.',
      'Welcome and onboard new members.'
    ],
    'member': [
      'Complete assigned committee deliverables by their deadlines.',
      'Attend chapter meetings and committee sessions.',
      'Contribute research to the committee’s coverage.'
    ]
  };

  const INVESTOR_RESPONSIBILITIES = {
    'pm': [
      'Set coverage priorities and the research agenda for the committee.',
      'Review and sign off on committee pitches before they go to the fund.',
      'Mentor associate portfolio managers and members.'
    ],
    'apm': [
      'Lead individual pitches and supervise member research.',
      'Support the portfolio manager in running committee sessions.'
    ],
    'member': []
  };

  const byValue = (list, value) => list.find(item => item.value === value) || null;
  const label = (list, value) => (byValue(list, value) || {}).label || '';

  function responsibilitiesFor(chapterRole, investorRole) {
    return [
      ...(RESPONSIBILITIES[chapterRole] || []),
      ...(INVESTOR_RESPONSIBILITIES[investorRole] || [])
    ];
  }

  // "Lela DiCrescenzo" -> "lela-dicrescenzo". The key that ties a portal
  // account to its entry in data/people.json, so publishing can update the
  // fields the portal owns and leave the rest of the entry alone.
  function slugify(name) {
    return String(name || '').toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  // "Lela DiCrescenzo" -> "ldicrescenzo". Used to propose a login, never to
  // guarantee one: the caller still has to check it is free.
  function proposeUsername(fullName) {
    const parts = String(fullName || '').trim()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z\s'-]/g, '')
      .split(/\s+/).filter(Boolean);
    if (!parts.length) return '';
    if (parts.length === 1) return parts[0].toLowerCase().replace(/[^a-z]/g, '');
    const first = parts[0][0];
    const last = parts[parts.length - 1];
    return (first + last).toLowerCase().replace(/[^a-z]/g, '');
  }

  return {
    CHAPTER_ROLES, INVESTOR_ROLES, SCHOOLS, COMMITTEES,
    RESPONSIBILITIES, INVESTOR_RESPONSIBILITIES,
    byValue, label, responsibilitiesFor, proposeUsername, slugify,
    isChapterAdmin: role => !!(byValue(CHAPTER_ROLES, role) || {}).admin,
    schoolLabel: value => label(SCHOOLS, value),
    committeeLabel: value => label(COMMITTEES, value),
    chapterRoleLabel: value => label(CHAPTER_ROLES, value),
    investorRoleLabel: value => label(INVESTOR_ROLES, value)
  };
});
