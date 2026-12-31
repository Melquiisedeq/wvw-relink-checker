'use strict';
// LAB (never merged). The preview has no /api: the captures come from here, recorded from the live site on 2026-12-31.
// The points are the site's own; the types are what the server saw in about 20 hours, stretched to the whole week.
const LAB_TAKEN = {"1-1":{"points":{"red":89120,"blue":73458,"green":77662},"flips":{"red":3276,"blue":3328,"green":3473},"maps":{"38":16,"95":14,"96":9,"1099":18},"by":{"38":{"red":7,"blue":4,"green":5},"95":{"red":3,"blue":7,"green":4},"96":{"red":2,"blue":2,"green":5},"1099":{"red":7,"blue":6,"green":5}},"types":{"camp":{"red":2488,"blue":2596,"green":2791},"tower":{"red":611,"blue":515,"green":539},"keep":{"red":171,"blue":212,"green":138},"castle":{"red":6,"blue":6,"green":6}}},"1-2":{"points":{"red":88869,"blue":101731,"green":81288},"flips":{"red":3673,"blue":3326,"green":3160},"maps":{"38":4,"95":2,"96":4,"1099":6},"by":{"38":{"red":2,"blue":1,"green":1},"95":{"red":0,"blue":1,"green":1},"96":{"red":2,"blue":2,"green":0},"1099":{"red":2,"blue":3,"green":1}},"types":{"camp":{"red":2787,"blue":2507,"green":2380},"tower":{"red":586,"blue":542,"green":551},"keep":{"red":237,"blue":248,"green":170},"castle":{"red":62,"blue":29,"green":59}}},"1-3":{"points":{"red":75710,"blue":103314,"green":79763},"flips":{"red":3077,"blue":3580,"green":3065},"maps":{"38":15,"95":13,"96":17,"1099":8},"by":{"38":{"red":2,"blue":9,"green":4},"95":{"red":6,"blue":5,"green":2},"96":{"red":9,"blue":5,"green":3},"1099":{"red":2,"blue":5,"green":1}},"types":{"camp":{"red":2321,"blue":2715,"green":2380},"tower":{"red":512,"blue":642,"green":450},"keep":{"red":183,"blue":162,"green":189},"castle":{"red":61,"blue":61,"green":46}}},"1-4":{"points":{"red":66692,"blue":73543,"green":74293},"flips":{"red":2656,"blue":3278,"green":3171},"maps":{"38":12,"95":6,"96":15,"1099":8},"by":{"38":{"red":4,"blue":2,"green":6},"95":{"red":3,"blue":3,"green":0},"96":{"red":3,"blue":3,"green":9},"1099":{"red":6,"blue":0,"green":2}},"types":{"camp":{"red":2122,"blue":2470,"green":2464},"tower":{"red":358,"blue":554,"green":465},"keep":{"red":137,"blue":214,"green":192},"castle":{"red":39,"blue":40,"green":50}}},"2-1":{"points":{"red":80649,"blue":93615,"green":105235},"flips":{"red":3844,"blue":3686,"green":4056},"maps":{"38":10,"95":8,"96":12,"1099":7},"by":{"38":{"red":4,"blue":3,"green":3},"95":{"red":4,"blue":2,"green":2},"96":{"red":3,"blue":3,"green":6},"1099":{"red":5,"blue":0,"green":2}},"types":{"camp":{"red":2873,"blue":2812,"green":3038},"tower":{"red":695,"blue":574,"green":707},"keep":{"red":237,"blue":283,"green":274},"castle":{"red":39,"blue":17,"green":36}}},"2-2":{"points":{"red":103075,"blue":103610,"green":81267},"flips":{"red":3810,"blue":3852,"green":4080},"maps":{"38":10,"95":12,"96":7,"1099":3},"by":{"38":{"red":4,"blue":4,"green":2},"95":{"red":4,"blue":6,"green":2},"96":{"red":2,"blue":3,"green":2},"1099":{"red":0,"blue":3,"green":0}},"types":{"camp":{"red":2798,"blue":2826,"green":3007},"tower":{"red":677,"blue":688,"green":773},"keep":{"red":298,"blue":304,"green":280},"castle":{"red":37,"blue":33,"green":20}}},"2-3":{"points":{"red":112196,"blue":109723,"green":100145},"flips":{"red":4218,"blue":4820,"green":4206},"maps":{"38":15,"95":18,"96":9,"1099":18},"by":{"38":{"red":5,"blue":6,"green":4},"95":{"red":3,"blue":8,"green":7},"96":{"red":1,"blue":3,"green":5},"1099":{"red":3,"blue":6,"green":9}},"types":{"camp":{"red":3084,"blue":3628,"green":3158},"tower":{"red":731,"blue":779,"green":655},"keep":{"red":335,"blue":354,"green":313},"castle":{"red":67,"blue":59,"green":80}}},"2-4":{"points":{"red":103880,"blue":108424,"green":86324},"flips":{"red":3629,"blue":3727,"green":3326},"maps":{"38":19,"95":17,"96":13,"1099":12},"by":{"38":{"red":10,"blue":4,"green":5},"95":{"red":4,"blue":7,"green":6},"96":{"red":3,"blue":9,"green":1},"1099":{"red":6,"blue":4,"green":2}},"types":{"camp":{"red":2660,"blue":2631,"green":2488},"tower":{"red":656,"blue":729,"green":582},"keep":{"red":246,"blue":297,"green":180},"castle":{"red":67,"blue":71,"green":76}}},"2-5":{"points":{"red":82036,"blue":113452,"green":89493},"flips":{"red":3633,"blue":4050,"green":3750},"maps":{"38":22,"95":25,"96":16,"1099":20},"by":{"38":{"red":3,"blue":9,"green":10},"95":{"red":9,"blue":12,"green":4},"96":{"red":3,"blue":5,"green":8},"1099":{"red":7,"blue":8,"green":5}},"types":{"camp":{"red":2718,"blue":2844,"green":2820},"tower":{"red":674,"blue":854,"green":653},"keep":{"red":234,"blue":306,"green":249},"castle":{"red":7,"blue":47,"green":28}}}};
let labWhole = true;
latestTakenFor = (m) => {
  const kept = m && LAB_TAKEN[m.id];
  if (!kept) return null;
  const { types, ...points } = kept;
  return { at: Date.parse(m.start_time), taken: labWhole ? kept : points };
};
{
  const root = document.createElement('div');
  root.className = 'lab-strip';
  root.addEventListener('click', (e) => e.stopPropagation());
  // An open window marks the rest of <body> inert.
  if (typeof MutationObserver === 'function') new MutationObserver(() => { if (root.inert) root.inert = false; }).observe(root, { attributes: true, attributeFilter: ['inert'] });
  const keys = [['Until the reset', false], ['After the reset', true]].map(([text, whole]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', () => { labWhole = whole; paint(); paintTakenCounts(); });
    return [b, whole];
  });
  const paint = () => { for (const [b, whole] of keys) b.setAttribute('aria-pressed', String(whole === labWhole)); };
  root.append(...keys.map(([b]) => b));
  document.body.append(root);
  paint();
}
