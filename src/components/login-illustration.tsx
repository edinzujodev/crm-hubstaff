/** The login page's picture: a task list (Open, In progress, Completed) on a stand. The old one is in login-illustration.old.tsx. */
export function LoginIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="30 210 470 350" fontFamily="Inter, system-ui, sans-serif" className={className} role="img" aria-label="A task list with open, in-progress and completed tasks">
    <defs><clipPath id="login-board-clip"><rect x="95" y="239" width="334" height="200" rx="8"/></clipPath><filter id="login-board-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="12" floodColor="#000" floodOpacity="0.35"/></filter></defs>
    <ellipse cx="255" cy="543" rx="165" ry="11" fill="#1a1a1d"/>
    <rect x="182" y="440" width="9" height="100" rx="4.5" fill="#e4e5e8"/><rect x="330" y="440" width="9" height="100" rx="4.5" fill="#e4e5e8"/>
    <ellipse cx="59" cy="439" rx="9" ry="39" fill="#6c6c72" transform="rotate(-18 59 439)"/>
    <ellipse cx="72" cy="445" rx="8" ry="33" fill="#8f8f95" transform="rotate(26 72 445)"/>
    <rect x="48" y="470" width="34" height="40" rx="4" fill="#8a8a90"/>
    <rect x="93.5" y="237.5" width="337" height="205" rx="10" fill="#fff" stroke="#d9dadf" strokeWidth="3" filter="url(#login-board-shadow)"/>
    <g clipPath="url(#login-board-clip)">
    <text x="105" y="253" fontSize="7.5" fontWeight="600" fill="#1c1c1f">Open <tspan fill="#8a8f98" fontWeight="500">8</tspan></text>
    <text x="143" y="253" fontSize="7.5" fontWeight="500" fill="#6b7079">In progress <tspan fill="#a2a6ad">10</tspan></text>
    <text x="207" y="253" fontSize="7.5" fontWeight="500" fill="#6b7079">Completed <tspan fill="#a2a6ad">15</tspan></text>
    <line x1="95" y1="259.5" x2="429" y2="259.5" stroke="#eceef1"/>
    <line x1="105" y1="258.5" x2="131" y2="258.5" stroke="#1c1c1f" strokeWidth="1.5"/>
    <rect x="372" y="244" width="47" height="12" rx="6" fill="#fde8ec" stroke="#f4b6c1"/>
    <text x="395.5" y="252.5" textAnchor="middle" fontSize="7" fontWeight="600" fill="#c62f45">8 critical</text>
    <rect x="105.5" y="266.5" width="89" height="10" rx="3" fill="none" stroke="#e2e4e8"/>
    <rect x="279.5" y="266.5" width="39" height="10" rx="3" fill="none" stroke="#e2e4e8"/>
    <rect x="324.5" y="266.5" width="39" height="10" rx="3" fill="none" stroke="#e2e4e8"/>
    <rect x="369.5" y="266.5" width="49" height="10" rx="3" fill="none" stroke="#e2e4e8"/>
    <rect x="95" y="283" width="334" height="13" fill="#f7f8fa"/><line x1="95" y1="283.5" x2="429" y2="283.5" stroke="#eceef1"/><line x1="95" y1="295.5" x2="429" y2="295.5" stroke="#eceef1"/>
    <rect x="122" y="287.5" width="22" height="4" rx="2" fill="#c4c8ce"/>
    <rect x="243" y="287.5" width="12" height="4" rx="2" fill="#c4c8ce"/>
    <rect x="262" y="287.5" width="12" height="4" rx="2" fill="#c4c8ce"/>
    <rect x="281" y="287.5" width="14" height="4" rx="2" fill="#c4c8ce"/>
    <rect x="302" y="287.5" width="18" height="4" rx="2" fill="#c4c8ce"/>
    <g>
    <line x1="95" y1="323.5" x2="429" y2="323.5" stroke="#eceef1"/>
    <path d="M109.4 307.2l2.8 2.8-2.8 2.8" fill="none" stroke="#6b7079" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="122" y="305" width="54" height="5" rx="2.5" fill="#3a3d44"/>
    <rect x="122" y="312" width="36" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="245.5" y="309.25" width="7" height="1.5" fill="#b9bdc4"/>
    <rect x="262" y="304" width="12" height="12" rx="3" fill="#efe6ff"/><text x="268" y="312.3" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#7c3aed">M</text>
    <circle cx="288" cy="310" r="6.25" fill="#5b4636" stroke="#e8d8c6" strokeWidth="1.5"/>
    <rect x="302" y="305.5" width="34" height="4.5" rx="2.25" fill="#3a3d44"/>
    <rect x="302" y="311.5" width="28" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="357" y="303.5" width="29" height="13" rx="3" fill="#7dd6ac"/>
    <rect x="390.5" y="304" width="28" height="12" rx="3" fill="#fff" stroke="#22b573"/>
    </g>
    <g opacity="0.6">
    <rect x="95" y="324" width="334" height="28" fill="#fafbfc"/>
    <line x1="95" y1="351.5" x2="429" y2="351.5" stroke="#eceef1"/>
    <path d="M109.4 335.2l2.8 2.8-2.8 2.8" fill="none" stroke="#6b7079" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="122" y="333" width="46" height="5" rx="2.5" fill="#8a8f98"/>
    <rect x="122" y="340" width="32" height="3.5" rx="1.75" fill="#c9ccd2"/>
    <rect x="243" y="332" width="12" height="12" rx="3" fill="#ee5a6f"/><g transform="translate(245.5 334.5) scale(0.7)" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round"><circle cx="5" cy="5" r="3.5"/><path d="M2.6 2.6l4.8 4.8"/></g>
    <rect x="262" y="332" width="12" height="12" rx="3" fill="#efe6ff"/><text x="268" y="340.3" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#7c3aed">M</text>
    <circle cx="288" cy="338" r="7" fill="#d4d6da"/>
    <rect x="302" y="333.5" width="42" height="4.5" rx="2.25" fill="#e5485f"/>
    <rect x="302" y="339.5" width="28" height="3.5" rx="1.75" fill="#c9ccd2"/>
    <rect x="357" y="331.5" width="29" height="13" rx="3" fill="#a8e6c8"/>
    <rect x="390.5" y="332" width="28" height="12" rx="3" fill="#fff" stroke="#7dd6ac"/>
    </g>
    <g>
    <rect x="95" y="352" width="334" height="28" fill="#fdecef"/>
    <rect x="95" y="352" width="2" height="28" fill="#e0294a"/>
    <line x1="95" y1="379.5" x2="429" y2="379.5" stroke="#f3d5db"/>
    <path d="M109.4 363.2l2.8 2.8-2.8 2.8" fill="none" stroke="#6b7079" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="122" y="361" width="62" height="5" rx="2.5" fill="#3a3d44"/>
    <rect x="122" y="368" width="26" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="243" y="360" width="12" height="12" rx="3" fill="#f97316"/><g transform="translate(245.5 362.5) scale(0.7)" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round"><path d="M2 5a3 3 0 1 0 1-2.2M2 1.5v2h2"/></g>
    <rect x="262" y="360" width="12" height="12" rx="3" fill="#e0f2fe"/><text x="268" y="368.3" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#0284c7">W</text>
    <circle cx="288" cy="366" r="6.25" fill="#4a3a2e" stroke="#e8d8c6" strokeWidth="1.5"/>
    <rect x="302" y="361.5" width="42" height="4.5" rx="2.25" fill="#e5485f"/>
    <rect x="302" y="367.5" width="28" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="357" y="359.5" width="29" height="13" rx="3" fill="#7dd6ac"/>
    <rect x="390.5" y="360" width="28" height="12" rx="3" fill="#fff" stroke="#22b573"/>
    </g>
    <g>
    <line x1="95" y1="407.5" x2="429" y2="407.5" stroke="#eceef1"/>
    <path d="M109.4 391.2l2.8 2.8-2.8 2.8" fill="none" stroke="#6b7079" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="122" y="389" width="40" height="5" rx="2.5" fill="#3a3d44"/>
    <rect x="122" y="396" width="38" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="245.5" y="393.25" width="7" height="1.5" fill="#b9bdc4"/>
    <rect x="262" y="388" width="12" height="12" rx="3" fill="#efe6ff"/><text x="268" y="396.3" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#7c3aed">M</text>
    <circle cx="288" cy="394" r="6.25" fill="#3f3f46" stroke="#d6d6da" strokeWidth="1.5"/>
    <rect x="302" y="389.5" width="34" height="4.5" rx="2.25" fill="#3a3d44"/>
    <rect x="302" y="395.5" width="28" height="3.5" rx="1.75" fill="#b9bdc4"/>
    <rect x="357" y="387.5" width="29" height="13" rx="3" fill="#16a865"/>
    <rect x="390.5" y="388" width="28" height="12" rx="3" fill="#fff" stroke="#22b573"/>
    </g>
    <g opacity="0.6">
    <rect x="95" y="408" width="334" height="28" fill="#fafbfc"/>
    <path d="M109.4 419.2l2.8 2.8-2.8 2.8" fill="none" stroke="#6b7079" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
    <rect x="122" y="419.5" width="50" height="5" rx="2.5" fill="#8a8f98"/>
    <rect x="243" y="416" width="12" height="12" rx="3" fill="#8b5cf6"/><g transform="translate(245.5 418.5) scale(0.7)" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round"><circle cx="5" cy="5" r="3.5"/><path d="M5 3v2l1.4 1"/></g>
    <rect x="262" y="416" width="12" height="12" rx="3" fill="#f1f2f4"/><text x="268" y="424.3" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#8a8f98">O</text>
    <circle cx="288" cy="422" r="7" fill="#8a8f98"/>
    <rect x="302" y="417.5" width="40" height="4.5" rx="2.25" fill="#8a8f98"/>
    <rect x="302" y="423.5" width="28" height="3.5" rx="1.75" fill="#c9ccd2"/>
    <rect x="357" y="415.5" width="29" height="13" rx="3" fill="#22b573"/>
    <rect x="390" y="415.5" width="29" height="13" rx="3" fill="#f06b80"/>
    </g>
    </g>
    <rect x="436" y="374" width="56" height="70" rx="8" fill="#e9eaed"/>
    <rect x="445" y="416" width="8" height="18" fill="#8a8a90"/><rect x="458" y="404" width="8" height="30" fill="#55555b"/><rect x="471" y="388" width="8" height="46" fill="#1c1c1f"/>
    </svg>
  );
}
