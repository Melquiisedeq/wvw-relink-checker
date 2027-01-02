'use strict';
// Tier maps: sector polygons, objective markers, tiers, claim emblems, tactics, pan and zoom.
// Ownership rides on the match object the standings fetch; positions come from the objective catalogue,
// and the polygons share the objectives' coordinate space. The terrain is a self-hosted wiki render, except
// the Seared Borderlands', a capture of the map in the game (MAP_IMAGE, and the top of css/maps.css).
const MAP_PANEL_NAME = Object.freeze({
  Center: 'Eternal Battlegrounds',
  RedHome: 'Red Borderlands',
  BlueHome: 'Blue Borderlands',
  GreenHome: 'Green Borderlands',
});
// Spawns are not objectives here: they never change hands. Their waypoints are drawn apart (SPAWN_AT).
const MAP_SKIP_TYPES = new Set(['Spawn']);
// Drawn biggest first, so the smaller shape stays on top.
const OBJ_DRAW_ORDER = ['Castle', 'Keep', 'Tower', 'Mercenary', 'Camp', 'Ruins'];
// Marker radius in map units, also their on-screen size at the default view.
// The radii of two markers on a map sum to less than their distance; tests/unit/page/map-positions.test.mjs
// holds it.
const OBJ_SIZE = Object.freeze({
  Castle: 118, Keep: 110, Tower: 100, Camp: 92, Mercenary: 92, Ruins: 80,
});
// How hard markers follow the zoom: 1 holds them fixed on screen, 0 pins them to the ground.
const MARKER_FOLLOW = 0.2;
// Markers that nearly follow the ground need a low ceiling or they grow huge.
const MAX_ZOOM = 4.5;

// How much a turn of the wheel widens the view: 1.18 a notch, and less for the small steps a touchpad sends by the
// dozen. A pinch on a touchpad comes as a wheel with ctrlKey and smaller steps still. deltaMode is read before
// deltaY: read after it, Firefox answers in pixels and a notch is no longer 3 lines.
function wheelZoom(e) {
  const notch = [100, 3, 1][e.deltaMode];   // pixels, lines, pages
  const turn = e.deltaY / notch * (e.ctrlKey ? 6 : 1);
  return Math.pow(1.18, Math.max(-1, Math.min(1, turn)));
}

// Where each picture sits in continent coordinates (x, y, w, h).
// `edge` is our border width in map units; it has to cover the 5-unit white line printed into every render.
// EBG's render also has a 23-unit line in the home colour that 14 does not cover; it is removed from the
// image, so a fresh render needs it removed again.
// `lite` is the same picture LITE_WIDTH pixels wide; a map opens on it and takes `src` once the zoom
// needs more pixels than it holds (upgradeTerrain).
const LITE_WIDTH = 1280;
const MAP_IMAGE = Object.freeze({
  38: { src: 'assets/map-ebg.webp', lite: 'assets/map-ebg-1280.webp', x: 8846.4, y: 12710.9, w: 3308.0, h: 3293.5, edge: 14 },
  1099: { src: 'assets/map-rbl.webp', lite: 'assets/map-rbl-1280.webp', x: 9133.8, y: 8866.1, w: 3228.6, h: 3245.6, edge: 14 },
  96: { src: 'assets/map-bbl.webp', lite: 'assets/map-bbl-1280.webp', x: 12718.3, y: 10865.3, w: 2660.6, h: 3623.1, edge: 14 },
  95: { src: 'assets/map-gbl.webp', lite: 'assets/map-gbl-1280.webp', x: 5534.1, y: 11493.7, w: 2693.0, h: 3638.3, edge: 14 },
  // One picture for the three Seared Borderlands maps, each its map's continent_rect, one pixel to the unit.
  1652: { src: 'assets/map-seared.webp', lite: 'assets/map-seared-1280.webp', x: 9214, y: 8958, w: 2560, h: 3584, edge: 14 },
  1651: { src: 'assets/map-seared.webp', lite: 'assets/map-seared-1280.webp', x: 5630, y: 11518, w: 2560, h: 3584, edge: 14 },
  1654: { src: 'assets/map-seared.webp', lite: 'assets/map-seared-1280.webp', x: 12798, y: 10878, w: 2560, h: 3584, edge: 14 },
});

// The three EBG mercenary camps have no usable coord (label_coord sits off the camp), so these are read
// off the map render at 1.1638 pixels per map unit, good to about 3 units.
const MERC_COORD = Object.freeze({
  '38-123': [9972.9, 14197.7],    // Molevekian Delve
  '38-125': [11284.6, 14096.6],   // Orgath Uplands
  '38-126': [10631.4, 15310.5],   // Darkrait Inlet: 61 units west of its spot, so it clears Quentin Lake
});
// Drawn off the game's spot to leave visible room between two close neighbours.
const MOVED_COORD = Object.freeze({
  '38-16': [10880.1, 15224.4],    // Quentin Lake: 30 units east, away from Darkrait Inlet
});

// The API gives the Seared Borderlands objectives (1652 and its copies 1651 and 1654) the positions of
// another map; these are where the game draws them. Keyed by the number after the map id, in 1652's
// space; the other two maps are 1652 moved by SEARED_SHIFT.
const SEARED_COORD = Object.freeze({
  39: [10503.0, 9623.4],
  38: [9895.3, 9893.4],
  40: [11185.8, 9738.5],
  52: [9541.8, 10147.3],
  51: [11362.6, 10274.4],
  37: [10494.8, 10119.5],
  33: [9538.0, 10760.9],
  32: [11298.0, 10824.3],
  64: [10303.1, 10766.3],
  65: [10608.4, 10765.4],
  63: [10306.8, 10976.4],
  66: [10662.2, 10975.6],
  62: [10487.7, 11168.5],
  35: [10115.4, 11313.5],
  53: [9660.3, 11390.9],
  36: [10850.2, 11518.9],
  50: [11328.7, 11404.9],
  34: [10509.2, 12158.2],
});
const SEARED_SHIFT = Object.freeze({ 1652: [0, 0], 1651: [-3584, 2560], 1654: [3584, 1920] });

// Where the page draws an objective. coord, not label_coord: label_coord is where the game writes the
// objective's *name*, clear of the building. The EBG mercenary camps have an empty coord; MERC_COORD stands
// in for them.
function objectiveAt(meta) {
  const [map, number] = String(meta.id).split('-');
  const seared = SEARED_COORD[number], shift = SEARED_SHIFT[map];
  if (seared && shift) return [seared[0] + shift[0], seared[1] + shift[1]];
  const at = MOVED_COORD[meta.id] || ((meta.coord && meta.coord.length) ? meta.coord
    : (MERC_COORD[meta.id] || meta.label_coord));
  return at || null;
}

// The game's own icons off the wiki, in assets/icons at 96px: the published 32 blurs at full zoom. Only Keep and
// Tower are published in all four colours; the others are recoloured to match those two.
const MARKER_ICON = Object.freeze({
  Castle: 'Event_Castle', Keep: 'Event_Keep', Tower: 'Event_Tower',
  Camp: 'Event_Camp', Ruins: 'Event_Ruins',
  // The three EBG mercenary camps. The wiki has the crossed poleaxes only as a bare glyph, so the disc
  // is rebuilt from the camp icon with the axes knocked into it.
  Mercenary: 'Event_Mercenary',
});
let plotSerial = 0;
// mapPollTimer, mapTickTimer, mapCatchUp and mapAhead are declared in popover.js.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && mapCatchUp) mapCatchUp();
});
window.addEventListener('focus', () => { if (mapCatchUp) mapCatchUp(); });

function markerIcon(type, owner) {
  const base = MARKER_ICON[type];
  if (!base) return null;
  const c = String(owner || '').toLowerCase();
  return `assets/icons/${base}${COLORS.includes(c) ? `_${c}` : ''}.webp`;
}

// Every upgrade a guild can install, its picture served from assets/icons. An id that is not here draws nothing,
// so a new upgrade degrades to its name alone.
const UPGRADE_ICONS = new Set([
  '1202661','1202662','1202663','1202664','1202665','1202666','1202667',
  '1202668','1202669','1202670','1202671','1202672','1202673','1202674',
  '1202675','1202676','1202677','1202678','1202679','1202680','1202681',
]);
const RENDER_FILE_RE = /^https:\/\/render\.guildwars2\.com\/file\/[0-9A-F]+\/(\d+)\.png$/;

function upgradeIcon(url) {
  const m = RENDER_FILE_RE.exec(String(url || ''));
  if (!m || !UPGRADE_ICONS.has(m[1])) return null;
  return `assets/icons/${m[1]}.webp`;
}

let objectiveCatalogue = null;
let upgradeCatalogue = null;
let tacticCatalogue = null;
const tacticAsked = new Set();
const sectorCache = new Map();

// The written-out copy (js/wvw-static.js), or null: the callers then ask the API.
function staticPack() {
  return (typeof WVW_STATIC === 'object' && WVW_STATIC) || null;
}

async function getObjectiveCatalogue() {
  if (objectiveCatalogue) return objectiveCatalogue;
  const pack = staticPack();
  if (pack && Array.isArray(pack.objectives) && pack.objectives.length) {
    const byId = new Map();
    for (const o of pack.objectives) byId.set(o.id, o);
    objectiveCatalogue = byId;
    return byId;
  }
  const list = await fetchJsonCached(`${API_BASE}/wvw/objectives?ids=all`);
  const byId = new Map();
  for (const o of Array.isArray(list) ? list : []) byId.set(o.id, o);
  objectiveCatalogue = byId;
  return byId;
}

// Asks for every upgrade line, so it does not wait on the objective catalogue.
async function getUpgradeCatalogue() {
  if (upgradeCatalogue) return upgradeCatalogue;
  const byId = new Map();
  try {
    const list = await fetchJsonCached(`${API_BASE}/wvw/upgrades?ids=all`);
    for (const u of Array.isArray(list) ? list : []) byId.set(u.id, u);
  } catch {
    // Upgrades are a nicety, so the map draws without them, but a failure is not kept: the open map's refresh and the next opening ask again.
    return byId;
  }
  upgradeCatalogue = byId;
  return byId;
}

// The guild tactics installed on an objective, distinct from the upgrade tier (bought by yaks).
// Fetched for the whole match in one request.
async function getTacticCatalogue(ids) {
  if (!tacticCatalogue) tacticCatalogue = new Map();
  // Asked, not just answered: an id the API declines to return would be requested again on every repaint.
  const want = [...new Set(ids)]
    .filter((id) => !tacticCatalogue.has(id) && !tacticAsked.has(id));
  if (!want.length) return tacticCatalogue;
  for (const id of want) tacticAsked.add(id);
  try {
    const list = await fetchJsonCached(`${API_BASE}/guild/upgrades?ids=${want.map(encodeURIComponent).join(',')}`);
    for (const u of Array.isArray(list) ? list : []) tacticCatalogue.set(u.id, u);
  } catch {
    // A dropped connection must not retire these ids for the session.
    for (const id of want) tacticAsked.delete(id);
  }
  return tacticCatalogue;
}

let emblemPieces = null;
let emblemPiecesPromise = null;

// Both halves of the emblem catalogue (backdrop and device shapes), once per session: an emblem needs both.
function getEmblemPieces() {
  if (emblemPieces) return Promise.resolve(emblemPieces);
  if (!emblemPiecesPromise) {
    emblemPiecesPromise = Promise.all([
      fetchJsonCached(`${API_BASE}/emblem/backgrounds?ids=all`),
      fetchJsonCached(`${API_BASE}/emblem/foregrounds?ids=all`),
    ]).then(([bgs, fgs]) => {
      const pack = (list) => {
        const byId = new Map();
        for (const x of Array.isArray(list) ? list : []) byId.set(x.id, x);
        return byId;
      };
      emblemPieces = { bg: pack(bgs), fg: pack(fgs) };
      return emblemPieces;
    })
      // Dropped rather than remembered as an empty catalogue: kept, it would blank every claim emblem until
      // reload, as the answer is fetched once. Clearing the promise lets the next claimed objective ask again.
      .catch(() => { emblemPiecesPromise = null; return { bg: new Map(), fg: new Map() }; });
  }
  return emblemPiecesPromise;
}

// Dye colours for the guild emblems: id to hex, the cloth value of each. base_rgb is not the colour
// (it is the reference each material transforms); /v2/colors publishes the colour after the shift.
// Baked in because ?ids=all is far larger. An id that is not here falls back to a dark ink.
const DYE_CLOTH =
  '1:7c6c53,2:252326,3:5f5c5c,4:484546,5:302e31,6:d3d0cf,7:003349,'
  + '8:016a87,9:004c6d,10:3682a0,11:001f34,12:48220f,13:41311d,14:58402a,'
  + '15:27251e,16:2a1607,17:472c17,18:361e03,19:353228,20:968469,21:301308,'
  + '22:564a38,23:7e6343,24:653b22,25:221b0b,26:5f4320,27:24417a,28:4a71bb,'
  + '29:04143e,30:122559,31:23578b,32:774b43,33:864135,34:5d2319,35:9f6a57,'
  + '36:965040,37:596680,38:2e4153,39:203a44,40:2f3148,41:314a48,42:485f5d,'
  + '43:28323f,44:2e525f,45:283a3d,46:3d5267,47:461041,48:5e1d64,49:793581,'
  + '50:9d5ca4,51:2d0923,52:666000,53:586e39,54:8a8127,55:1d653b,56:00260e,'
  + '57:0e2c0b,58:42865a,59:0a4f27,60:0f2f24,61:07351a,62:453b2e,63:3e4130,'
  + '64:714910,65:3f3921,66:5d2e0f,67:8a6732,68:3e4447,69:21292d,70:a7998e,'
  + '71:370400,72:464636,73:491a05,74:828a92,75:57534c,76:0e1c25,77:171b28,'
  + '78:241620,79:261702,80:0f1c14,81:201906,82:1e1725,83:250f0b,84:2b1618,'
  + '85:241209,86:0a1b1a,87:1a1829,88:161c0e,89:323c41,90:9a8372,91:7c6c53,'
  + '92:403d46,93:7c888a,94:9b8e79,96:4b3f39,97:373f38,98:746970,99:5f6460,'
  + '100:45463e,101:666455,102:ba6f57,103:615449,104:3c3900,105:455100,'
  + '106:5b6a00,107:272400,108:747f21,109:a04b17,110:3b0c00,111:ca6b39,'
  + '112:983f17,113:5f1700,114:452863,115:230f3d,116:5e468c,117:301a4d,'
  + '118:8160af,119:330002,120:a9484c,121:c2616a,122:470000,123:660006,'
  + '124:b65a80,125:751943,126:a9365e,127:4d0026,128:2f0019,129:405612,'
  + '130:192700,131:163900,132:235000,133:62893c,134:2d8c7f,135:00514c,'
  + '136:003831,137:006c6c,138:002323,139:353574,140:292159,141:6b6eb9,'
  + '142:4d5398,143:151340,144:7a4400,145:5e3100,146:895500,147:9b6c00,'
  + '148:ab8726,314:483f42,315:af9f7c,332:9c6a46,333:927743,334:827b3e,'
  + '335:86706b,336:998b70,337:765f54,338:562400,339:426d23,340:514500,'
  + '341:453000,342:2c1d00,343:b96b6b,344:bd8861,345:bb9755,346:959b5f,'
  + '347:7d9664,348:68947b,349:698f97,350:7579a1,351:8a6c99,352:945648,'
  + '353:736751,354:a37973,355:8f8f71,356:738083,357:8d7277,358:2b322e,'
  + '359:6d7a4a,360:5e785b,361:50706a,362:506773,363:5b5e78,364:715063,'
  + '365:814646,366:765632,367:4b4422,368:57291b,369:5a3808,370:273300,'
  + '371:4a3751,372:302a41,373:7f7363,374:c55d4b,375:9d3e2d,376:85241a,'
  + '377:580800,378:470000,379:b4752a,380:98560b,381:864000,382:7b3000,'
  + '383:624225,384:4b382e,385:5b5f63,434:6f4326,435:5a4620,436:4d2121,'
  + '437:552f16,438:383c16,439:514a64,440:36273f,441:482a3d,442:8e8a78,'
  + '443:bdbab9,444:857a60,445:8e9881,446:7f7272,447:a0826c,448:7d8674,'
  + '449:777987,450:4b3a2d,451:2c3439,452:6b5b3c,453:392920,454:473f33,'
  + '455:2f281c,456:21130e,457:4d3e26,458:292c36,459:4f3929,460:807383,'
  + '461:74867d,462:9e8b66,463:4a2a2a,464:342d38,465:393522,466:6c3e2d,'
  + '467:695637,468:88533f,469:483b1b,470:2b230c,471:3d2b31,472:4a361a,'
  + '473:1a181b,474:524f4f,475:6b6969,476:3b393c,477:9d9a9a,478:624c3f,'
  + '479:81654d,480:9c7e51,481:a16d55,482:000000,483:000008,484:323b2d,'
  + '485:343223,582:752200,583:21356a,584:9d8e6c,585:c7a23d,586:330000,'
  + '587:a0a8b9,588:284e82,589:523776,590:6687c6,591:e09e5c,592:770000,'
  + '593:6b1400,594:e38350,595:ee9566,596:d8aa86,597:414f53,598:b2a740,'
  + '599:1a4400,600:a97815,601:371700,602:322f00,603:595fa9,604:411e00,'
  + '605:382800,606:00453e,607:103300,608:500c00,609:3a0f32,610:7d7a7a,'
  + '611:8e8a88,612:687600,613:7cb286,614:7895cd,615:662d6c,616:893203,'
  + '617:1c5a2d,618:4d2a00,619:b34d74,620:a366aa,621:d8b080,622:ac6620,'
  + '623:cc8a48,624:b7678b,625:005f7c,626:42447f,627:47514b,628:ccb471,'
  + '629:5a0000,630:63a46f,631:9cc4a0,632:2a5c05,633:b14d3b,634:22788f,'
  + '635:75974a,636:86a956,637:a9c188,638:499864,639:43978c,640:6369b5,'
  + '641:8e2652,642:d4b254,643:888266,644:382f67,645:6b654c,646:b5bc72,'
  + '647:b95629,648:97322c,649:8fa7d3,650:e7a876,651:e0ae73,652:dabc6b,'
  + '653:8ac094,654:9ebc75,655:b3bc5e,656:efab8b,657:f7aa9d,658:a895c3,'
  + '659:cb8ca9,660:83bbac,661:c1b759,662:9398d6,663:b88dbc,664:85b3c1,'
  + '665:d9ab95,666:a94165,667:884a8e,668:d8aca4,669:e18076,670:541c54,'
  + '671:9b83bc,672:b1a4c3,673:87000a,674:00405b,675:3c2456,676:386299,'
  + '677:6e3b00,678:bd7294,679:c99eb2,680:610a35,681:6bac9e,682:55ad9a,'
  + '683:96bab1,684:787dc0,685:8f77b0,686:642700,687:736d00,688:5b4e00,'
  + '689:297549,690:97a53b,691:488f9f,692:496100,693:c5bd70,694:4b772a,'
  + '695:7b7600,696:01776e,697:9d922a,698:a0252f,699:f39a91,700:3d70a2,'
  + '701:765c9d,702:f79b7e,703:a99c81,704:005d5d,705:431a00,706:6b5490,'
  + '707:868bc9,708:9da0c4,709:064224,710:ac7db1,711:bc9dbf,712:6fa2b1,'
  + '713:5699ae,714:96b1ba,715:89932a,1053:e17967,1054:3e4100,1149:791a09,'
  + '1150:440000,1151:601300,1152:2d0000,1153:550000,1154:a1660c,'
  + '1155:c58d36,1156:455139,1157:3e574f,1158:42485a,1159:47435a,'
  + '1160:573e4f,1161:574747,1231:3c6a65,1232:3d5e6f,1233:597d8f,'
  + '1234:578984,1235:2f4d4a,1236:304550,1237:cb8c16,1238:dab44d,'
  + '1239:9c5915,1240:8b2e12,1241:423a31,1242:8e8b73,1243:354100,'
  + '1244:6e7a36,1245:5b6100,1246:466300,1247:212400,1248:4c7200,'
  + '1249:443582,1250:664785,1251:7f8f05,1252:005562,1253:290935,'
  + '1254:3d125d,1265:9e5353,1266:928032,1267:9c6c3d,1268:597c35,'
  + '1269:376f8d,1270:6f378d,1271:604600,1272:31581d,1273:064857,'
  + '1274:4c0e4c,1275:5a2200,1276:4e0000,1277:003127,1278:002911,'
  + '1279:1c1c43,1280:411313,1281:3a2e03,1282:4f0821,1301:8fffa2,'
  + '1302:ffb088,1303:fffc5e,1304:ff8cac,1305:82c8ff,1306:b390ff,'
  + '1307:aeb6d7,1308:a9bdd4,1309:a5cdc9,1310:c0a8d3,1311:afd7b5,'
  + '1312:d1c3a7,1333:edb227,1334:810000,1335:580000,1336:990000,'
  + '1337:d89d00,1338:c37600,1348:080900,1349:110000,1350:0f0000,'
  + '1351:04000c,1352:080009,1353:0b0005,1354:000000,1355:001000,'
  + '1356:000908,1357:00030c,1358:3b7d8c,1359:814381,1360:537a3e,'
  + '1361:a28800,1362:8a5200,1363:9b0f29,1364:37342c,1365:7e6121,'
  + '1366:48443c,1367:5d5951,1368:4f3f12,1369:7a5f2d,1370:745a00,'
  + '1371:3e0100,1372:3d212f,1373:8a4800,1374:cfcfb1,1375:730e00,'
  + '1376:001f4c,1377:3b5475,1378:27528b,1379:001c67,1380:6091d3,'
  + '1381:0c203d,1382:8795a8,1383:495566,1384:7793b9,1453:630007,'
  + '1454:00001a,1455:0a000a,1456:310000,1457:3d003d,1458:2c004c,'
  + '1477:b74725,1478:210000,1481:f6f0b3,1485:898989,1486:185240,'
  + '1489:1e1c1f,1490:ab0078,1493:172585,1495:7a9600,1497:bd000b,'
  + '1498:2d2c3f,1499:b08f80,1537:f05000,1538:ff9303,1539:ffec4c,'
  + '1540:c40000,1541:ee2500,1542:070000,1549:e8e2e1,1550:52abec,'
  + '1551:e8ffff,1552:fafffa,1553:ffffff,1554:77ba83,1573:714737,'
  + '1574:4d5420,1575:fbc940,1576:2d231f,1577:28aeae,1578:2c2400,'
  + '1579:c8aa82,1580:000000,1581:738983,1582:262626,1583:543831,'
  + '1584:b2a99d,1585:343434,1592:326b35,1593:303d62,1594:330202,'
  + '1595:1a8ac5,1596:d4f058,1597:b06200,1598:a1947e,1599:060a13,'
  + '1600:8f7224,1601:3d3900,1602:a97451,1617:001e00,1618:917707,'
  + '1619:913600,1620:603a00,1621:3e9500,1622:000000,1623:230050,'
  + '1624:b9b9f4,1625:ab00ab,1627:5e005e,1628:00002f,1629:5b00d4,'
  + '1633:000f45,1634:ca9800,1635:a47b0e,1636:77d5ff,1637:003e9a,'
  + '1638:ffd96b,1639:ff4900,1640:717171,1641:474747,1642:8a0c0c,'
  + '1643:653b3b,1644:a94900,1645:04042e,1646:725439,1647:a4a5a6,'
  + '1648:5b522d,1649:3b4753,1650:144382,1651:001f6e,1652:1e364f,'
  + '1653:2323cb,1654:125ba3,1655:298829,1656:009400,1657:13d413,'
  + '1658:004a00,1659:d40303,1660:882929,1661:6e1a1a,1662:933f3f,'
  + '1663:6d643f,1664:b58b00,1665:715e0a,1666:7e6500,1667:004991,'
  + '1668:ffff8c,1669:99a5b1,1670:078585,1671:fcf2d5,1672:d9b0ff,'
  + '1673:9eefff,1674:ffff99,1675:ff69b7,1676:ffe09f,1677:ffbebe,'
  + '1678:7eff7e,1679:004432,1680:78aa00,1681:0d7953,1682:000000,'
  + '1683:000000,1684:000000,1685:000000,1686:000000,1687:00a14f,'
  + '1688:000000,1689:085c08,1690:026140,1691:000078,1692:7f0036,'
  + '1693:12002a,1694:096868,1696:292988,1698:693f69,1699:680968,'
  + '1700:36007f,1701:802d2d,1702:9d0024,1703:00004a,1704:230050,'
  + '1706:6d5c12,1707:585858,1708:f4d4fb,1709:063667,1710:4f1e36,'
  + '1711:4d774d';

let dyeRgb = null;

// Parsed on first sight, not at load.
function dyeHex(id) {
  if (!dyeRgb) {
    dyeRgb = new Map();
    for (const pair of DYE_CLOTH.split(',')) {
      const cut = pair.indexOf(':');
      if (cut > 0) dyeRgb.set(Number(pair.slice(0, cut)), pair.slice(cut + 1));
    }
  }
  return dyeRgb.get(Number(id)) || null;
}

// The dye, untouched: with the emblem's own backdrop underneath there is nothing to correct. The
// fallback covers a dye added to the game after the table was written.
function emblemInk(hex) {
  const n = hex ? parseInt(hex, 16) : NaN;
  if (!Number.isFinite(n)) return [0.09, 0.07, 0.04];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// The emblem as a stack of tinted layers, bottom first.
// The foreground's FIRST layer is not drawn: it is the whole device in base red and the later layers are
// the masks for the coloured regions, so drawing it paints the device wrong. The background has one layer.
function emblemLayers(info, pieces) {
  const em = info && info.emblem;
  if (!em || !pieces) return [];
  const out = [];
  const flags = new Set(em.flags || []);

  const bgEntry = pieces.bg.get(em.background && em.background.id);
  const bgColors = (em.background && em.background.colors) || [];
  for (const [i, src] of ((bgEntry && bgEntry.layers) || []).entries()) {
    out.push({
      src,
      hex: dyeHex(bgColors[i]),
      flipH: flags.has('FlipBackgroundHorizontal'),
      flipV: flags.has('FlipBackgroundVertical'),
    });
  }

  const fgEntry = pieces.fg.get(em.foreground && em.foreground.id);
  const fgColors = (em.foreground && em.foreground.colors) || [];
  const fgLayers = ((fgEntry && fgEntry.layers) || []).slice(1);
  for (const [i, src] of fgLayers.entries()) {
    out.push({
      src,
      hex: dyeHex(fgColors[i]),
      flipH: flags.has('FlipForegroundHorizontal'),
      flipV: flags.has('FlipForegroundVertical'),
    });
  }
  return out;
}

// One filter per colour, built on first use in the defs it is given. Shared by the map and the detail panel.
function emblemFilterFactory(defs, prefix) {
  const made = new Map();
  return (hex) => {
    const key = hex || '-';
    if (made.has(key)) return made.get(key);
    const id = `${prefix}-${made.size}`;
    const filt = svgEl('filter', {
      id, 'color-interpolation-filters': 'sRGB',
      x: '0', y: '0', width: '100%', height: '100%',
    });
    const [er, eg, eb] = emblemInk(hex);
    filt.appendChild(svgEl('feColorMatrix', {
      type: 'matrix',
      values: `0 0 0 0 ${er.toFixed(4)}  0 0 0 0 ${eg.toFixed(4)}`
        + `  0 0 0 0 ${eb.toFixed(4)}  0 0 0 1 0`,
    }));
    defs.appendChild(filt);
    made.set(key, id);
    return id;
  };
}

// Draws the stack into one box. A flip is a mirror about the box's own
// centre, which is why the translate is twice the edge plus the span.
function paintEmblem(parent, layers, box, filterFor) {
  for (const layer of layers) {
    const im = svgImage({
      class: 'claim-emblem', href: layer.src, filter: `url(#${filterFor(layer.hex)})`,
      x: box.x, y: box.y, width: box.w, height: box.h,
    });
    if (layer.flipH || layer.flipV) {
      im.setAttribute('transform',
        `translate(${layer.flipH ? 2 * box.x + box.w : 0}`
        + ` ${layer.flipV ? 2 * box.y + box.h : 0})`
        + ` scale(${layer.flipH ? -1 : 1} ${layer.flipV ? -1 : 1})`);
    }
    parent.appendChild(im);
  }
}

// Everything the emblem needs, resolved together. Keyed by guild and kept as the promise, so six
// markers of one guild share one request.
const emblemPending = new Map();

function guildEmblem(guildId) {
  if (!emblemPending.has(guildId)) {
    // true: the stored copy is good enough for a thumbnail-sized badge.
    const pending = Promise.all([getGuildInfo(guildId, true), getEmblemPieces()])
      .then(([info, pieces]) => {
        // getEmblemPieces answers empty when the catalogue failed: kept, that guild would stay blank until reload.
        if (!pieces.bg.size || !pieces.fg.size) emblemPending.delete(guildId);
        return { info, layers: emblemLayers(info, pieces) };
      });
    // Dropped if it fails so the next marker can retry; a kept rejection would blank that guild's emblem.
    pending.catch(() => emblemPending.delete(guildId));
    emblemPending.set(guildId, pending);
  }
  return emblemPending.get(guildId);
}

async function getSectors(mapId) {
  if (sectorCache.has(mapId)) return sectorCache.get(mapId);
  const pack = staticPack();
  const baked = pack && pack.sectors && pack.sectors[String(mapId)];
  if (Array.isArray(baked) && baked.length) {
    sectorCache.set(mapId, baked);
    return baked;
  }
  const list = await fetchJsonCached(
    `${API_BASE}/continents/2/floors/3/regions/7/maps/${encodeURIComponent(mapId)}/sectors?ids=all`);
  const arr = (Array.isArray(list) ? list : []).filter((x) => Array.isArray(x.bounds));
  // Only a real answer is kept, as in getGuildInfo: a cached empty one would blank that map for the session.
  if (arr.length) sectorCache.set(mapId, arr);
  return arr;
}

function flippedAgo(iso) {
  if (!iso) return null;
  const ms = Date.now() - steadyClockLead - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

// Tier is not in the objective data: it is how many upgrade steps the yaks have paid for. yaks_required
// is the cost of one step, not the running total, which is why this sums as it goes.
function objectiveTier(meta, ob) {
  const line = upgradeCatalogue && upgradeCatalogue.get(meta.upgrade_id);
  if (!line || !Array.isArray(line.tiers)) return null;
  const yaks = Number(ob.yaks_delivered || 0);
  let spent = 0;
  let reached = 0;
  let floor = 0;
  let next = null;
  for (const t of line.tiers) {
    const at = spent + Number(t.yaks_required || 0);
    if (yaks >= at) { reached += 1; floor = at; }
    else if (!next) next = { name: t.name, at };
    spent = at;
  }
  return {
    tier: reached,
    tiers: line.tiers,
    name: reached ? line.tiers[reached - 1].name : null,
    yaks,
    floor,
    next,
  };
}

// Where each waypoint stands, in the objectives' coordinates, from the permanent points of interest (the
// "Emergency Waypoint" entries belong to the tactic and come and go). Baked in because they do not move.
// x, y and the point's own id, which a chat link is made of (waypointChat).
const WAYPOINT_AT = Object.freeze({
  // Eternal Battlegrounds
  '38-1': [10836.5, 13669.2, 1214], '38-2': [11554.7, 15223.9, 1215],
  '38-3': [9648.4, 15184.7, 1216], '38-9': [10621.7, 14619.2, 1213],
  // Desert Borderlands
  '1099-106': [9492.8, 10632.5, 2221], '1099-113': [10774.6, 10071.3, 2301],
  '1099-114': [12032.4, 10704.6, 2150],
  // Alpine Borderlands, blue and green
  '96-32': [15173.9, 12869.5, 1239], '96-33': [13083.0, 12921.3, 1235],
  '96-37': [14013.8, 12465.6, 1237],
  '95-32': [8005.9, 13509.5, 1245], '95-33': [5915.0, 13561.3, 1241],
  '95-37': [6845.8, 13105.6, 1243],
  // Seared Borderlands, red, blue and green
  '1652-32': [11251.2, 10896.6, 4174], '1652-33': [9490.5, 10752.5, 4236],
  '1652-37': [10421.6, 10108.7, 4182],
  '1654-32': [14835.2, 12816.6, 4204], '1654-33': [13074.5, 12672.5, 4221],
  '1654-37': [14005.6, 12028.7, 4161],
  '1651-32': [7667.2, 13456.6, 1245], '1651-33': [5906.4, 13312.5, 1241],
  '1651-37': [6837.6, 12668.7, 1243],
});

// The game's chat link for a point of interest: the byte 4, then the id as four little-endian bytes,
// base64'd between [& and ]. Built here because a wrong character is a link that goes nowhere.
function waypointChat(poiId) {
  if (!poiId) return null;
  const b = [4, poiId & 255, (poiId >> 8) & 255, (poiId >> 16) & 255, (poiId >> 24) & 255];
  return `[&${btoa(String.fromCharCode(...b))}]`;
}

// navigator.clipboard may be missing or refused; execCommand('copy') is the fallback.
function legacyCopy(text) {
  const had = document.activeElement?.matches(':focus-visible') ? document.activeElement : null;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  // Selecting the text took the focus: a keyboard user keeps their place on the map.
  had?.focus({ preventScroll: true });
  return ok;
}

function copyChatLink(text) {
  const legacy = () => {
    try { return legacyCopy(text); }
    catch { return false; }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).then(() => true, legacy);
  }
  return Promise.resolve(legacy());
}

// Eternal Battlegrounds, placed by eye: the real bearings (100 to 158 degrees) all point into the claim
// badge. Offsets are in units of the marker's own radius, x right and y down.
const WAYPOINT_NUDGE = Object.freeze({
  // Overlook, red's keep. Tucked in until it just laps the icon's edge.
  '38-1': [-1.00, 0.74],
  // Valley, blue's keep.
  '38-2': [-1.08, 0.64],
  // Lowlands, green's keep. Clear of the tier shields (to 0.76r across) and the claim badge (from 0.09r down).
  '38-3': [1.32, -0.44],
  // Stonemist. Low and left, the one quarter the claim badge never reaches.
  '38-9': [-0.86, 0.78],
});

// The team whose spawn a keep belongs to: a garrison to its map's home team, a side keep to the invader whose
// spawn lies just south of it, each Eternal Battlegrounds keep to its own colour. No API field names it. A keep
// missing here has only its upgrade.
const KEEP_SPAWN_TEAM = Object.freeze({
  '38-1': 'red', '38-2': 'blue', '38-3': 'green',
  '1099-113': 'red', '1099-106': 'green', '1099-114': 'blue',
  '96-37': 'blue', '96-33': 'red', '96-32': 'green',
  '95-37': 'green', '95-33': 'blue', '95-32': 'red',
  '1652-37': 'red', '1652-33': 'green', '1652-32': 'blue',
  '1654-37': 'blue', '1654-33': 'red', '1654-32': 'green',
  '1651-37': 'green', '1651-33': 'blue', '1651-32': 'red',
});

// Each team's spawn waypoint, by map: the team, x, y and the point's id. /v2/wvw/objectives gives a spawn's
// sector but no position; the point is the one permanent waypoint inside that sector.
// The Seared Borderlands have none: the API no longer serves those maps to check a point against.
const SPAWN_AT = Object.freeze({
  38: [['red', 10562.3, 13020.3, 1019], ['blue', 11889.6, 15719.6, 1018], ['green', 9081.6, 15652.5, 1020]],
  1099: [['red', 10757.3, 9181.3, 2276], ['blue', 12111.4, 11893.5, 2187], ['green', 9518.5, 11814.3, 2247]],
  96: [['blue', 14086.6, 11879, 1238], ['red', 13150.5, 14147.3, 1236], ['green', 14978.1, 14088.8, 1240]],
  95: [['green', 6918.6, 12519, 1244], ['blue', 5982.5, 14787.3, 1242], ['red', 7810.1, 14728.8, 1246]],
});
// Map units: the waypoint icon's side, one for a keep's and a spawn's; the radius of a spawn's disc and of its click.
const WAYPOINT_SIZE = 100;
const SPAWN_DISC = 62;
const SPAWN_REACH = 84;

// No API field says whether an objective has a waypoint, and the upgrade catalogue is not the whole answer: a keep
// held by its spawn team has one at any tier, tier 0 included. Any other keep, and Stonemist, has one once the
// catalogue's waypoint upgrade is built. It says the waypoint EXISTS, not that it is usable.
function hasWaypoint(ob, tierInfo) {
  if (ob && ob.type === 'Keep') {
    const team = KEEP_SPAWN_TEAM[ob.id];
    if (team && String(ob.owner || '').toLowerCase() === team) return true;
  }
  if (!tierInfo || !tierInfo.tier) return false;
  for (let i = 0; i < tierInfo.tier; i++) {
    const t = tierInfo.tiers[i];
    for (const up of (t && t.upgrades) || []) {
      if (/waypoint/i.test(up.name || '')) return true;
    }
  }
  return false;
}

// Copies a chat link and says so at x, y for a moment; where copying fails, the link itself is shown, slid back
// inside the map when the mark stands by its edge. The drawn text is not read out: only a copy that worked is said,
// by the popover's live region.
function copyAndSay(g, chat, x, y, size) {
  copyChatLink(chat).then((ok) => {
    if (!g.isConnected) return;
    const note = svgEl('text', { class: 'wvw-wp-note', x, y, 'font-size': size, 'text-anchor': 'middle' });
    note.textContent = ok ? 'copied' : chat;
    g.appendChild(note);
    const says = note.getBoundingClientRect(), map = g.closest('.wvw-plot-wrap').getBoundingClientRect();
    const out = Math.max(map.left + 2 - says.left, 0) || Math.min(map.right - 2 - says.right, 0);
    if (out) note.setAttribute('x', x + out * note.getBBox().width / says.width);
    const live = g.closest('.info-popover').querySelector(':scope > [role="status"]');
    setTimeout(() => note.remove(), 1400);
    if (!ok) return;
    // One timer a region, so an earlier copy's cannot empty a later one's word. Written a step after it is
    // emptied: both at once are no change to a screen reader. A pick made meanwhile keeps its words.
    clearTimeout(live.unsay);
    live.textContent = '';
    live.unsay = setTimeout(() => {
      live.textContent = 'copied';
      live.unsay = setTimeout(() => { if (live.textContent === 'copied') live.textContent = ''; }, 1400);
    }, 100);
  });
}

// A team's spawn waypoint: the waypoint on that team's colour, a click or a key copies its chat link. `below`
// puts the word under it, where the score bar would cover it above.
function spawnMark([team, , , poi], below) {
  const w = WAYPOINT_SIZE;
  const chat = waypointChat(poi);
  const g = svgEl('g', { class: `wvw-spawn own-${team}`, tabindex: '0', role: 'button' });
  g.appendChild(svgEl('circle', { class: 'reach', r: SPAWN_REACH }));
  g.appendChild(svgEl('circle', { class: 'disc', r: SPAWN_DISC }));
  g.appendChild(svgImage({ href: 'assets/icons/Waypoint.webp', x: -w / 2, y: -w / 2, width: w, height: w }));
  const tip = svgEl('title', {});
  tip.textContent = `${team.charAt(0).toUpperCase()}${team.slice(1)} spawn waypoint \u2014 click to copy its chat link, then paste it in game`;
  g.appendChild(tip);
  const copy = (e) => {
    e.stopPropagation();
    copyAndSay(g, chat, 0, below ? w * 1.52 : -w * 0.98, w * 0.7);
  };
  g.addEventListener('click', copy);
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(e); }
  });
  return g;
}

// The keyboard's way to a keep's waypoint badge. The badge is drawn inside the marker, itself a button, and a button
// inside a button reaches no screen reader: this one follows the marker, clear but for its ring, and presses the badge.
function waypointKey(marker, p) {
  const g = svgEl('g', {
    class: 'wvw-wp-key', tabindex: '0', role: 'button',
    'aria-label': `${p.meta.name || p.ob.id} waypoint \u2014 click to copy its chat link, then paste it in game`,
  });
  const disc = svgEl('circle', { class: 'disc', r: SPAWN_DISC });
  g.appendChild(disc);
  const press = () => marker.querySelector('.is-copyable')?.dispatchEvent(new MouseEvent('click'));
  // Past the marker, a click reaching the popover is a tap on its empty space and drops the pick.
  g.addEventListener('click', (e) => { e.stopPropagation(); press(); });
  g.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); }
  });
  // Over the badge the marker has now; out of the Tab order while it has none.
  const place = () => {
    const im = marker.querySelector('.is-copyable image');
    if (!im) {
      // Hidden with the focus on it, the key would drop it to the page.
      if (document.activeElement === g) marker.focus({ preventScroll: true });
      g.setAttribute('display', 'none');
      return;
    }
    g.removeAttribute('display');
    disc.setAttribute('cx', Number(im.getAttribute('x')) + WAYPOINT_SIZE / 2);
    disc.setAttribute('cy', Number(im.getAttribute('y')) + WAYPOINT_SIZE / 2);
  };
  return { g, place };
}

// Held off to the side, in the direction the waypoint really lies. Only the bearing is kept, not the
// distance: drawn to scale the badge would land underneath the icon it belongs to.
function waypointBadge(r, p) {
  const w = WAYPOINT_SIZE;
  const g = svgEl('g', { class: 'wvw-wp' });
  const chat = waypointChat((WAYPOINT_AT[p.meta.id] || [])[2]);

  const put = (cx, cy) => {
    const im = svgImage({
      href: 'assets/icons/Waypoint.webp',
      x: cx - w / 2, y: cy - w / 2, width: w, height: w,
    });
    g.appendChild(im);

    const tip = svgEl('title', {});
    tip.textContent = chat
      ? 'Waypoint \u2014 click to copy its chat link, then paste it in game'
      : 'Waypoint \u2014 contested while the objective is under attack';
    g.appendChild(tip);

    if (chat) {
      g.classList.add('is-copyable');
      g.addEventListener('click', (e) => {
        // The badge sits inside the marker's group: a copy would also select the objective.
        e.stopPropagation();
        copyAndSay(g, chat, cx, cy - w * 0.8, r * 0.5);
      });
    }
    return g;
  };

  const fixed = WAYPOINT_NUDGE[p.meta.id];
  if (fixed) return put(fixed[0] * r, fixed[1] * r);

  const at = WAYPOINT_AT[p.meta.id];
  let dx = -1, dy = -1;
  if (at) { dx = at[0] - p.x; dy = at[1] - p.y; }
  const d = Math.hypot(dx, dy) || 1;

  // Bearing, clockwise from straight up, checked against what is parked around the marker: the tier shields
  // hold the top from -46 to 46 degrees to about 1.0r, and the claim badge sits at 133 degrees out to roughly 1.8r.
  let a = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  let out = Math.min(Math.max(d, r * 1.22), r * 1.7);

  if (a < 45 || a > 315) {
    // Above the shields. Pushing outward keeps the real bearing.
    out = Math.max(out, r * 1.55);
  } else if (a > 95 && a < 190) {
    // Straight into the claim badge: clearing a box that deep would strand the icon next to another marker, so it takes
    // the upper left, the one corner nothing else uses.
    a = 315;
    out = r * 1.5;
  }

  const rad = (a * Math.PI) / 180;
  return put(Math.sin(rad) * out, -Math.cos(rad) * out);
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (name, attrs) => {
  const el = document.createElementNS(SVG_NS, name);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
};
// Both href spellings, for the browsers that read only xlink:href.
const svgImage = (attrs) => {
  const el = svgEl('image', attrs);
  el.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', attrs.href);
  return el;
};

// The heraldic shield both badges are cut from, centred on (cx, cy).
function shieldPath(cx, cy, w, h, cls) {
  const x = cx - w / 2, y = cy - h / 2;
  return svgEl('path', {
    class: cls,
    d: `M${x} ${y}h${w}v${h * 0.5}`
      + `q0 ${h * 0.32} ${-w / 2} ${h * 0.5}`
      + `q${-w / 2} ${-h * 0.18} ${-w / 2} ${-h * 0.5}z`,
  });
}

// The kills a map shows over its rates' span: the window, or the stall it spreads over. The tab's title and
// the corner read it through this one function, so the figures cannot part.
function fightCount(rates, type) {
  return {
    kills: Math.round((rates.per.get(type) || 0) * rates.span / 600000),
    mins: Math.round(rates.span / 60000),
  };
}

// ---- who fights on a map ---------------------------------------------
// Each team's share of the corner's kills, from the copy's readings (latestFightsOf, js/api.js). Who killed whom is not
// published: what is said of a pair is only what the kills and deaths prove.
const FIGHT_MAPS = KILLS_MAP_ORDER;
const FIGHT_FEW = 10;          // fewer kills in the window name no fight
const FIGHT_CLEAR = 0.7;       // two teams with this share of the kills leave out a third with none
const BIG_KILLS = 25;          // kills of one team on another, in one step of the map's counts
const BIG_STEP_S = 7 * 60;     // a longer step is not one fight
const BIG_BACK_S = 3 * 60;     // a step sooner than this after a stop is not surely of now
const sumOf = (list) => list.reduce((n, x) => n + x, 0);

// For each two teams, by index in COLORS: `both`, the kills between them, and `sure`, the fewest one of them made on
// the other. Three teams' kills and deaths leave only how a pair splits its own kills unknown. Deaths with no killer are
// taken out of all three alike. Null when the two counts do not fit each other.
function fightPairs(kills, deaths) {
  const all = sumOf(kills);
  const fair = all / Math.max(sumOf(deaths), 1);
  const d = deaths.map((n) => n * fair);
  const pairs = [[0, 1, 2], [0, 2, 1], [1, 2, 0]].map(([a, b, other]) => ({
    teams: [a, b],
    both: d[a] + d[b] - kills[other],
    sure: Math.max(kills[a] - d[other], d[b] - kills[other], kills[b] - d[other], d[a] - kills[other]),
  }));
  return pairs.some((p) => p.both < -Math.max(2, all * 0.05)) ? null : pairs;
}

// The teams fighting on the map `type` over the window of `view` (killView), most kills first: { kills, by COLORS; lit,
// the teams of a big fight; rest, the other teams with a line }. Null with no readings at both ends of the window: the
// kills on the four maps find them, as the page's clock is not the server's, so the three teams' kills add up to the number.
function mapFight(view, reads, type) {
  if (!view || !view.rates || !view.base || !reads) return null;
  const shows = (n) => reads.findLastIndex(([, counts]) =>
    FIGHT_MAPS.every((t, i) => sumOf(counts.slice(i * 6, i * 6 + 3)) === (Number(n[t]) || 0)));
  const first = shows(view.base.n);
  const last = shows(view.high);
  if (first < 0 || last < 0) return null;
  const from = FIGHT_MAPS.indexOf(type) * 6;
  const list = reads.map(([at, n]) => ({ at, kills: n.slice(from, from + 3), deaths: n.slice(from + 3, from + 6) }));
  const grew = (a, b, what) => b[what].map((n, i) => n - a[what][i]);
  const kills = grew(list[first], list[last], 'kills');
  const all = sumOf(kills);
  if (all < FIGHT_FEW) return null;

  const big = new Set();
  let moved = list[0].at; // when this map's counts last rose
  // When the counts of every map last came back from a stop: that first step brings all the stop held, and the next can
  // still be made partly of kills from before it.
  let back = -Infinity;
  for (let i = 1; i <= last; i++) {
    if (list[i].at - list[i - 1].at > BIG_STEP_S) back = list[i].at;
    const k = grew(list[i - 1], list[i], 'kills');
    const d = grew(list[i - 1], list[i], 'deaths');
    if (!sumOf(k) && !sumOf(d)) continue;
    if (i > first && list[i].at - back >= BIG_BACK_S && list[i].at - moved <= BIG_STEP_S) {
      for (const p of fightPairs(k, d) || []) if (p.sure >= BIG_KILLS) p.teams.forEach((t) => big.add(t));
    }
    moved = list[i].at;
  }
  const clear = (fightPairs(kills, grew(list[first], list[last], 'deaths')) || []).find((p) => p.both >= all * FIGHT_CLEAR);
  const order = [0, 1, 2].sort((a, b) => kills[b] - kills[a]);
  return {
    kills,
    lit: order.filter((t) => big.has(t)),
    rest: order.filter((t) => !big.has(t) && (kills[t] || !clear || clear.teams.includes(t))),
  };
}

// The corner's lines under its number: one per team in the fight, those of a big fight framed together with the
// swords between them.
function fightLines({ kills, lit, rest }) {
  const row = (t) => {
    const e = missedEl('span', `wvw-hud-team own-${COLORS[t]}`);
    e.append(missedEl('b', '', String(kills[t])), ` ${COLORS[t][0].toUpperCase()}${COLORS[t].slice(1)}`);
    return e;
  };
  const out = [];
  if (lit.length) {
    const tied = missedEl('span', 'wvw-hud-tied');
    lit.forEach((t, i) => {
      if (i) {
        const seam = missedEl('span', 'wvw-hud-seam');
        seam.innerHTML = GLYPH_SWORD;
        tied.appendChild(seam);
      }
      tied.appendChild(row(t));
    });
    out.push(missedEl('span', 'wvw-hud-bigfight', 'Big fight'), tied);
  }
  return [...out, ...rest.map(row)];
}

// The busiest map's swords: the icon cut in two, each half swinging about its hilt to strike at the cross
// (css/maps.css). The tab and the corner each hold one, started in step.
function strikeSwords() {
  const box = document.createElement('span');
  box.className = 'wvw-clash';
  const part = (cls, file) => {
    const im = document.createElement('img');
    im.className = `wvw-clash-sword ${cls}`;
    im.src = `assets/icons/Event_Swords_${file}.webp`;
    im.alt = '';
    im.width = 14;
    im.height = 14;
    return im;
  };
  const dot = (cls) => {
    const e = document.createElement('span');
    e.className = cls;
    return e;
  };
  const shine = dot('wvw-clash-shine');
  shine.appendChild(dot('wvw-clash-band'));
  box.append(part('is-back', 'back'), part('is-up', 'up'), dot('wvw-clash-flash'), shine);
  for (let i = 0; i < 5; i++) box.appendChild(dot(`wvw-clash-spark wvw-clash-spark-${i}`));
  return box;
}

// The shine across the corner's number, moved by transform alone (perf-paint.spec.mjs): a window slides over it carrying a bright copy
// that slides back as far (.wvw-hud-shine, css/maps.css). The copy's text is data-text, so the number's own text stays whole.
function hudShine(text) {
  const win = document.createElement('span');
  win.className = 'wvw-hud-shine';
  win.setAttribute('aria-hidden', 'true');
  const copy = document.createElement('span');
  copy.className = 'wvw-hud-shine-in';
  copy.dataset.text = text;
  win.appendChild(copy);
  return win;
}

// The corner of the busiest map strikes with its tab. Called every second: only a change does anything.
function strikeCorner(hud, on, tab) {
  // Not yet on the page: its animations do not exist to be set in step.
  if (!hud.isConnected || hud.classList.contains('is-striking') === on) return;
  hud.classList.toggle('is-striking', on);
  const box = hud.querySelector('.wvw-hud-swords');
  const had = box.querySelector('.wvw-hud-clash');
  const big = hud.querySelector('.wvw-hud-big');
  const lit = big.querySelector('.wvw-hud-shine');
  if (!on) { if (had) had.remove(); if (lit) lit.remove(); return; }
  big.appendChild(hudShine(big.firstChild.textContent));
  const wrap = document.createElement('span');
  wrap.className = 'wvw-hud-clash';
  wrap.appendChild(strikeSwords());
  box.appendChild(wrap);
  // The strike, the shine on the number and the tab's own all count from the same moment.
  const ref = tab && tab.getAnimations({ subtree: true }).find((a) => a instanceof CSSAnimation);
  if (ref && ref.currentTime !== null) for (const a of hud.getAnimations({ subtree: true })) a.currentTime = ref.currentTime;
}

const HUD_RESET_TIP = 'Counting starts about 10 minutes after the reset: there is nothing earlier this week to compare with.';
const HUD_NO_WINDOW_TIP = 'Not enough kill data to count 10 minutes.';

// "20 s", "41 min", "2 h 5 min": how long ago, for the balloons.
function ageWords(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

// A score time `at` (the server's time) no older than `ms`.
const scoreFresh = (at, ms) => steadyNow() - at <= ms;
// How often an open map counting from its own readings asks the kill history again (pullFresh).
const KILLS_ASK_AGAIN_MS = 60 * 1000;

// The two corners over the map: kills on the left, on the right the age of the match's data
// (matchScoreRoseAt). Text on a shadow, no box; they go while the map is zoomed. Built once per map;
// paint() rewrites them in place, so the status region keeps its identity.
function buildMapCorners(wrap, matchId) {
  const svg = wrap.querySelector('.wvw-plot');
  const note = missedEl('p', 'wvw-hud-note');
  note.id = `wvw-hud-note-${++plotSerial}`;
  note.hidden = true;
  let openKey = null;
  const tips = { fights: '', when: '' };
  const hover = window.matchMedia && matchMedia('(hover: hover)').matches;
  const close = () => {
    openKey = null;
    note.hidden = true;
    for (const b of wrap.querySelectorAll('.wvw-hud-btn')) b.setAttribute('aria-expanded', 'false');
  };
  note.addEventListener('click', (e) => { e.stopPropagation(); close(); });
  // Under the teams' lines, which its text explains, and over them as far as the map, which cuts it, has no room below.
  const placeNote = () => {
    note.style.top = openKey === 'fights' && !lines.hidden
      ? `${Math.min(left.offsetHeight, wrap.clientHeight - note.offsetHeight - 4)}px` : '';
  };

  // One text for the hover title and the touch balloon.
  const corner = (side, key, btn) => {
    const box = missedEl('div', `wvw-hud wvw-hud-${side}`);
    btn.type = 'button';
    btn.className = 'wvw-hud-btn';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', note.id);
    if (hover) btn.title = tips[key];
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const was = openKey === key;
      close();
      if (was) return;
      openKey = key;
      note.textContent = tips[key];
      note.className = `wvw-hud-note at-${side}`;
      note.hidden = false;
      placeNote();
      btn.setAttribute('aria-expanded', 'true');
    });
    btn.addEventListener('keydown', (e) => {
      // Closes the balloon, not the popover behind it.
      if (e.key === 'Escape' && openKey) { e.stopPropagation(); close(); }
    });
    box.appendChild(btn);
    box.hidden = true;
    return box;
  };

  const swords = missedEl('img');
  swords.src = 'assets/icons/Event_Swords.webp';
  swords.alt = '';
  swords.width = 18;
  swords.height = 18;
  // Line one: the number and "kills" with its window. Line two, when the number is old or its window has a gap:
  // where its data ends, or the gap.
  const big = missedEl('span', 'wvw-hud-big');
  const bigNum = missedEl('span');
  big.appendChild(bigNum);
  const small = missedEl('span', 'wvw-hud-small');
  const smallSep = missedEl('span');
  const smallMins = missedEl('span');
  const smallLong = missedEl('span', 'wvw-hud-long');
  const smallShort = missedEl('span', 'wvw-hud-short');
  const smallTail = missedEl('span');
  smallTail.append(smallSep, smallMins, smallLong, smallShort);
  small.append('kills', smallTail);
  const line1 = missedEl('span', 'wvw-hud-line');
  line1.append(big, small);
  const lead = missedEl('span');
  const smallTime = missedEl('time', 'wvw-hud-when');
  const smallMark = missedEl('span');
  const line2 = missedEl('span', 'wvw-hud-small wvw-hud-small2');
  line2.append(smallMark, lead, smallTime);
  const fightsBtn = missedEl('button');
  const txt = missedEl('span', 'wvw-hud-txt');
  txt.append(line1, line2);
  // The strike's swords lie over the corner's own icon, which this box holds in place.
  const swordsBox = missedEl('span', 'wvw-hud-swords');
  swordsBox.appendChild(swords);
  const lines = missedEl('span', 'wvw-hud-teams');
  lines.hidden = true;
  let linesOf = '';
  fightsBtn.append(swordsBox, txt, lines);
  const left = corner('l', 'fights', fightsBtn);

  const ago = missedEl('time', 'wvw-hud-ago');
  const mark = missedEl('span');
  const word = missedEl('span', '', 'data from ');
  const val = missedEl('span', 'wvw-hud-when');
  ago.append(mark, word, val);
  const whenBtn = missedEl('button');
  whenBtn.appendChild(ago);
  // Spoken only when the state turns, not every second.
  const live = missedEl('span', 'wvw-hud-live');
  live.setAttribute('role', 'status');
  const right = corner('r', 'when', whenBtn);
  right.appendChild(live);

  wrap.append(left, right, note);

  const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const setTip = (key, btn, text) => {
    if (text === tips[key]) return;
    tips[key] = text;
    if (hover) btn.title = text;
    if (openKey === key) note.textContent = text;
  };
  // The kills side, from killView for the map on show. No window: a dash and only "kills", never 0 from a window
  // nobody counted. Four looks: current; old for a normal reason (a slow map); old with no proof yet; old for an
  // abnormal one (API behind or map frozen: "⚠ data up to HH:MM", number dimmed, the sign and the words being the
  // signal, not the colour). `at`: when the score last rose. `reads`: latestFightsFor's.
  const paintKills = (view, type, isStale, at, reads) => {
    const rates = view && view.rates;
    const line = rates && type ? fightCount(rates, type) : null;
    const { odd, old, unproven } = line ? killLook(view, isStale) : { odd: false, old: false, unproven: false };
    // A window over 15 min takes two lines too: no data reached us for a while.
    const two = old || (!!line && view.long);
    const hole = !!line && view.longOk && !old;
    const kills = line ? String(line.kills) : '–';
    if (bigNum.textContent !== kills) {
      put(bigNum, kills);
      const copy = big.querySelector('.wvw-hud-shine-in');
      if (copy) copy.dataset.text = kills;
    }
    smallTail.hidden = !line;
    left.classList.toggle('is-dim', odd);
    left.classList.toggle('is-two', two);
    line2.hidden = !two;
    put(smallSep, line ? (two ? ' in ' : ' · ') : '');
    put(smallMins, line ? String(line.mins) : '');
    put(smallLong, line ? ' min' : '');
    put(smallShort, line ? 'm' : '');
    const fight = mapFight(view, reads, type);
    put(lead, hole ? 'data gap ' : two ? (old && !odd && !unproven ? (view.still ? 'no new kills since before ' : 'no new kills since ') : 'data up to ') : '');
    put(smallMark, odd ? '\u26a0\u00a0' : '');
    // Beside the teams' lines the words may wrap, never inside an hour.
    const whole = (hours) => (fight ? hours.replace(/\s/g, '\u00a0') : hours);
    if (hole) {
      put(smallTime, whole(`${missedHhmm(view.gap.from)}\u2013${missedHhmm(view.gap.to)}`));
      smallTime.removeAttribute('datetime');
    } else if (two) {
      // Still all along, the oldest reading is not where the data stops.
      const at = (odd || unproven) && view.still ? view.upTo : view.clock;
      put(smallTime, whole(missedHhmm(at)));
      smallTime.dateTime = new Date(at).toISOString();
    } else {
      put(smallTime, '');
      smallTime.removeAttribute('datetime');
    }
    const key = fight ? JSON.stringify(fight) : '';
    left.classList.toggle('is-old', old);
    if (key !== linesOf) {
      linesOf = key;
      lines.replaceChildren(...(fight ? fightLines(fight) : []));
      lines.hidden = !fight;
      left.classList.toggle('has-teams', !!fight);
    }
    let text;
    if (!line) {
      const wait = view && view.counting;
      text = view && view.noWindow === 'reset' ? HUD_RESET_TIP
        : wait && wait.ready > steadyNow()
          ? `Counting since ${missedHhmm(wait.since)}, ready about ${missedHhmm(wait.ready)}.`
          : HUD_NO_WINDOW_TIP;
    } else {
      const t = missedHhmm(view.clock);
      const behind = (fallback) => missedHhmm(isStale && at ? at : fallback);
      // The tail names the stall only when it, not the pace, kept the swords off.
      const tail = view.jumpHeld
        ? ` No swords: the kills came all at once after ${Math.round(view.stall / 60000)} min with no updates.` : '';
      if (view.long) {
        // The count is a running total: the kills made in the gap are in it. Same start as the minutes in the corner.
        text = `${line.kills} kills from ${missedHhmm(view.clock - view.rates.span)} to ${t}, with no updates until ${missedHhmm(view.gap.to)}.`
          + (hole ? ' The swords count the pace per 10 minutes.' : '')
          + (odd ? ` The game's API has been behind since ${behind(view.clock)}, so this is not now.` : unproven ? ` No newer data from the game's API since ${t} yet.` : old ? ` No new kills since ${t}, as on a quiet map.` : '') + tail;
      } else if (odd && view.still) {
        text = `The kill count has not moved from ${t} to ${missedHhmm(view.upTo)}. The game's API has been behind since ${behind(view.upTo)}, so this is not now.`;
      } else if (unproven && view.still) {
        text = `The kill count has not moved from ${t} to ${missedHhmm(view.upTo)}. No newer data from the game's API yet: an empty map or the API behind, too soon to tell.`;
      } else if (unproven) {
        text = `${line.kills} kills in the ${line.mins} min up to ${t}. No newer data from the game's API yet: a quiet map or the API behind, too soon to tell.${tail}`;
      } else if (odd) {
        text = `${line.kills} kills in the ${line.mins} min up to ${t}. The game's API has been behind since ${behind(view.clock)}, so this is not now.${tail}`;
      } else if (old && view.still) {
        text = `No new kills since before ${t}, as on an empty map. ${line.kills} kills in the last ${line.mins} min.`;
      } else if (old) {
        text = `No new kills since ${t}, as on a quiet map. ${line.kills} kills in the ${line.mins} min up to then.${tail}`;
      } else {
        text = `Player kills on this map in the last ${line.mins} minutes. Orange swords mark each map past 50; with several, the busiest one strikes.${tail}`;
      }
      if (fight) text += ' Each line is a team in the fight and its own kills.';
      if (fight && fight.lit.length) text += ` Big fight: one team killed ${BIG_KILLS} or more of another within a few minutes.`;
    }
    setTip('fights', fightsBtn, text);
    if (openKey === 'fights') placeNote();
  };
  let stale = null;
  const state = {
    // view: killView's answer for this match (null before one); type: the map on show; at: ms the score last rose,
    // 0 if unknown; reads: latestFightsFor's. The kills show whenever the age does.
    paint(view, type, at, reads) {
      left.hidden = !at;
      right.hidden = !at;
      if (!at) { paintKills(view, type, false, 0, reads); stale = null; return; }
      const age = Math.max(0, steadyNow() - at);
      const isStale = age > HUD_STALE_MS;
      paintKills(view, type, isStale, at, reads);
      ago.classList.toggle('is-stale', isStale);
      ago.dateTime = new Date(at).toISOString();
      const mins = Math.floor(age / 60000);
      // Past the limit the sign is the signal, never the colour alone.
      put(mark, isStale ? '⚠ ' : '');
      put(val, missedHhmm(at));
      const answered = gameAnsweredAt.get(matchId);
      const late = isStale ? `, ${ageWords(age)} ago` : '';
      const kept = newestMatches.get(matchId);
      // The body on show decides the wording, not the game's last answer: ours may be the newer.
      const fromCopy = !!answered && !!kept && latestBodyAt.has(kept.match);
      setTip('when', whenBtn, fromCopy
        ? `Score last changed at ${missedHhmm(at)}${late}, read by our server. The game last answered this page ${ageWords(Date.now() - answered)} ago.`
        : `Score last changed at ${missedHhmm(at)}${late}. This page checks the game every 30 s; `
          + `${answered ? `last answer ${ageWords(Date.now() - answered)} ago` : 'no answer yet'}.`
          + " The game's data runs about 40 s behind play.");
      if (stale !== null && stale !== isStale) {
        put(live, isStale ? `No new map data for ${mins} min` : 'New map data again');
      }
      stale = isStale;
    },
  };

  if (svg && window.MutationObserver) {
    const full = svg.viewBox.baseVal.width;
    new MutationObserver(() => {
      const zoomed = svg.viewBox.baseVal.width < full * 0.98;
      wrap.classList.toggle('is-zoomed', zoomed);
      if (zoomed) close();
    }).observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
  }
  return state;
}

// ---- Righteous Indignation ------------------------------------------
// Five minutes (wiki), on every objective but sentries, during which the guards cannot be hurt: it
// answers "can I take it back yet" rather than "who owns this".
const RI_MS = 5 * 60 * 1000;
// Covers CLOCK_BAND_MS of lead noise and the Date's whole second.
const RI_SLACK_MS = 10 * 1000;

function riLeft(iso) {
  if (!iso) return 0;
  const end = new Date(iso).getTime() + RI_MS;
  const left = end - (Date.now() - steadyClockLead);
  return riValid(left) ? left : 0;
}

// A remainder past five minutes and the margin means the page's clock is wrong: no badge is better than a false one.
function riValid(left) {
  return left > 0 && left <= RI_MS + RI_SLACK_MS;
}

function riClock(ms) {
  const s = Math.ceil(Math.min(ms, RI_MS) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Crossed swords and a countdown, under the marker. The group carries its own expiry in a data
// attribute, so the one-second tick sweeps the DOM with no registry to keep in step with repaints.
function riBadge(r, ob) {
  // Ruins have no guards, so there is nothing to protect.
  if (!ob || ob.type === 'Ruins') return null;
  const left = riLeft(ob.last_flipped);
  if (!left) return null;
  const g = svgEl('g', { class: 'wvw-ri' });
  g.dataset.until = String(new Date(ob.last_flipped).getTime() + RI_MS);
  // No number in the tip: it is written on the thirty-second repaint while the clock ticks every second.
  const tip = svgEl('title', {});
  tip.textContent = 'Righteous Indignation \u2014 just flipped, and its'
    + ' guards take no damage until this runs out';
  g.appendChild(tip);

  g.appendChild(svgEl('rect', {
    x: -r * 1.3, y: r * 1.05, width: r * 2.6, height: r * 0.95,
    rx: r * 0.475,
  }));
  const im = svgImage({
    href: 'assets/icons/Event_Swords.webp', x: -r * 1.16, y: r * 1.15,
    width: r * 0.75, height: r * 0.75,
  });
  g.appendChild(im);

  const t = svgEl('text', {
    x: -r * 0.3, y: r * 1.525, 'font-size': r * 0.68,
    'dominant-baseline': 'central',
  });
  t.textContent = riClock(left);
  g.appendChild(t);
  return g;
}

// Rewrites the clocks and drops the badges whose five minutes are up. Text only, no fetch, so it can
// run every second beside the thirty-second refresh.
function tickRi(root) {
  for (const g of root.querySelectorAll('.wvw-ri')) {
    const left = Number(g.dataset.until) - (Date.now() - steadyClockLead);
    if (!riValid(left)) { g.remove(); continue; }
    const t = g.querySelector('text');
    if (t) t.textContent = riClock(left);
  }
}

// The guild's emblem on a gold shield at the marker's lower left, larger than the tier shields so
// claimed and upgraded never get confused. The shield is drawn at once and the emblem drops in when the
// lookup lands, so a slow guild call never holds up the map.
function claimBadge(r, guildId, emblemFilter) {
  // Pulled in over the disc rather than hung off its corner: a full radius out it reads as a second object.
  const w = r * 1.12, h = w * 1.06;
  const cx = r * 0.74, cy = r * 0.68;
  const g = svgEl('g', { class: 'wvw-claim' });
  // Two shields, one inside the other: the bright rim and the darker field it frames.
  g.appendChild(shieldPath(cx, cy, w, h, 'claim-rim'));
  g.appendChild(shieldPath(cx, cy, w * 0.82, h * 0.82, 'claim-field'));
  guildEmblem(guildId).then(({ layers }) => {
    if (!layers.length) return;
    // A real emblem has a device inside a backdrop; any smaller and the inner shape is gone.
    paintEmblem(g, layers, {
      x: cx - w * 0.38, y: cy - h * 0.39, w: w * 0.76, h: w * 0.76,
    }, emblemFilter);
  }).catch(() => { /* the shield alone still says claimed */ });
  return g;
}

// One shield per tier along the TOP of the marker, none at tier 0, laid out as the game does: one dead
// centre, two flanking it, three with one back in the centre. Degrees from straight up.
const TIER_ANGLES = [null, [0], [-24, 24], [-46, 0, 46]];

function tierShields(r, tier) {
  const g = svgEl('g', { class: 'wvw-tierpips' });
  const angles = TIER_ANGLES[tier];
  if (!angles) return g;
  const w = r * 0.42, h = w * 1.15;
  // At w*1.15 tall, a centre of 0.76r lands each shield's top edge on the outline at 1.0r.
  const R = r * 0.76;
  for (const a of angles) {
    const t = (a * Math.PI) / 180;
    g.appendChild(shieldPath(Math.sin(t) * R, -Math.cos(t) * R, w, h));
  }
  return g;
}

// One map, drawn: the wrapper, with applyLive, ringChanged, selectObjective and paintFocus on it, or null with
// nothing to place.
function buildMapStage(matchOpened, mapData, sectors, catalogue, onSelect) {
  // Who holds what, and only that. Empty means nobody knows yet, a real state and not an error.
  const ownersOf = (data, isLive) => {
    const byId = new Map();
    if (isLive) for (const ob of (data && data.objectives) || []) byId.set(ob.id, ob);
    return byId;
  };
  // Reassigned by applyLive: titles and the detail panel name the team of the body last read.
  let match = matchOpened;
  let owners = ownersOf(mapData, matchIsLive(match));

  // The markers come from the catalogue, never from the match: what exists on a map and where it sits do
  // not change at a relink, so the map is always whole and only ownership waits. No owner is drawn Neutral.
  const blank = (meta) => ({ id: meta.id, type: meta.type, owner: 'Neutral' });
  const pts = [];
  for (const meta of catalogue.values()) {
    if (meta.map_id !== mapData.id) continue;
    if (MAP_SKIP_TYPES.has(meta.type)) continue;
    const at = objectiveAt(meta);
    if (!at) continue;
    pts.push({ ob: owners.get(meta.id) || blank(meta), meta, x: at[0], y: at[1] });
  }
  // A map with nothing to place is no map: the caller says so instead of drawing bare terrain.
  if (!pts.length) return null;

  // The viewBox comes from the sector outlines, so nothing has to agree about map bounds.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const sec of sectors) {
    for (const [x, y] of sec.bounds) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return null;
  const pad = (maxX - minX) * 0.02;
  minX -= pad; maxX += pad; minY -= pad; maxY += pad;
  const fullW = maxX - minX, fullH = maxY - minY;

  const wrap = document.createElement('div');
  wrap.className = 'wvw-plot-wrap';

  const svg = svgEl('svg', {
    class: 'wvw-plot',
    viewBox: `${minX} ${minY} ${fullW} ${fullH}`,
    preserveAspectRatio: 'xMidYMid meet',
    // Chromium puts a box that clips its content in the Tab order, a stop with no name.
    tabindex: '-1',
  });

  // One flattening filter per colour on this map, built on first use. The alpha channel passes through,
  // so only the layer's shape survives, filled with the guild's own dye.
  const defs = svgEl('defs', {});
  svg.appendChild(defs);
  const emblemFilter = emblemFilterFactory(defs, `wvw-emblem-${++plotSerial}`);

  const ownerBySector = new Map();
  for (const p of pts) {
    if (p.meta.sector_id) ownerBySector.set(p.meta.sector_id, p.ob.owner);
  }
  // Terrain first, everything else on top of it.
  const picture = MAP_IMAGE[mapData.id];
  const terrainAt = (src) => {
    const img = svgImage({
      href: src, x: picture.x, y: picture.y,
      width: picture.w, height: picture.h,
      preserveAspectRatio: 'none',
    });
    return img;
  };
  let terrain = null;
  if (picture) {
    terrain = terrainAt(picture.lite);
    svg.appendChild(terrain);
  }

  // Three passes, not one: a single pass lets the next sector's fill paint over the previous outline,
  // where the line between two owners matters most. The dark pass also buries the pale sector borders
  // printed into the render.
  const land = svgEl('g', { class: picture ? 'over-terrain' : '' });
  const edgeW = (picture && picture.edge) || 14;
  const tinted = [];
  const fills = svgEl('g', {});
  const unders = svgEl('g', { class: 'wvw-edges-under', 'stroke-width': edgeW });
  const overs = svgEl('g', { class: 'wvw-edges', 'stroke-width': edgeW * 0.44 });
  for (const sec of sectors) {
    const owner = String(ownerBySector.get(sec.id) || 'neutral').toLowerCase();
    const points = sec.bounds.map(([x, y]) => `${x},${y}`).join(' ');
    const poly = svgEl('polygon', { class: `wvw-sector own-${owner}`, points });
    const t = svgEl('title', {});
    t.textContent = sec.name || '';
    poly.appendChild(t);
    fills.appendChild(poly);
    unders.appendChild(svgEl('polygon', { points }));
    const edge = svgEl('polygon', { class: `own-${owner}`, points });
    overs.appendChild(edge);
    tinted.push({ id: sec.id, fill: poly, edge, points });
  }
  land.appendChild(fills);
  land.appendChild(unders);
  land.appendChild(overs);
  svg.appendChild(land);

  const markers = svgEl('g', {});
  pts.sort((a, b) => OBJ_DRAW_ORDER.indexOf(a.ob.type) - OBJ_DRAW_ORDER.indexOf(b.ob.type));
  const nodes = [];

  // What each marker was last drawn from, so a refresh redraws only the objectives that changed. Tier and waypoint are
  // in the key because upgradeCatalogue usually lands after the first drawing.
  const drawnFrom = new WeakMap();
  const markerKey = (p) => {
    const tierInfo = objectiveTier(p.meta, p.ob);
    return JSON.stringify(p.ob) + '|' + (tierInfo ? tierInfo.tier : '-')
      + '|' + hasWaypoint(p.ob, tierInfo);
  };
  // The first draw and the live update both. The marker's listeners live on the group itself, so emptying it is safe.
  const paintMarker = (g, p) => {
    drawnFrom.set(g, markerKey(p));
    const r = OBJ_SIZE[p.ob.type] || 14;
    const owner = String(p.ob.owner || 'neutral').toLowerCase();
    const tierInfo = objectiveTier(p.meta, p.ob);
    const tier = tierInfo ? tierInfo.tier : 0;
    const selected = g.classList.contains('is-selected') ? ' is-selected' : '';
    const lit = g.classList.contains('is-lit') ? ' is-lit' : '';
    g.setAttribute('class', `wvw-marker own-${owner} tier-${tier}${selected}${lit}`);
    while (g.firstChild) g.removeChild(g.firstChild);

    // Little more than the icon's painted disc: a wider target swallows the badges hanging off the marker, which
    // have to answer for themselves.
    g.appendChild(svgEl('circle', { class: 'hit', r }));
    // The icon already carries the team colour: a disc behind would only show as a second ring.
    const markerSrc = markerIcon(p.ob.type, p.ob.owner);
    if (markerSrc) {
      const icon = svgImage({
        class: 'pip', href: markerSrc,
        x: -r, y: -r, width: r * 2, height: r * 2,
      });
      g.appendChild(icon);
    }
    const wp = hasWaypoint(p.ob, tierInfo);
    if (wp) g.appendChild(waypointBadge(r, p));
    if (p.ob.claimed_by) g.appendChild(claimBadge(r, p.ob.claimed_by, emblemFilter));
    // Last, so the claim badge does not cross the shields.
    if (tier) g.appendChild(tierShields(r, tier));
    const ri = riBadge(r, p.ob);
    if (ri) g.appendChild(ri);
    const ringUntil = missedRingUntil(match.id, p.meta.id);
    if (ringUntil) g.appendChild(missedRingMark(r, ringUntil));
    const tip = svgEl('title', {});
    // The same words the detail panel uses.
    const ownerId = COLORS.includes(owner) ? matchTeamId(match, owner) : null;
    const tierName = tierInfo && tierInfo.tier ? tierInfo.name : null;
    tip.textContent = `${p.meta.name || p.ob.id} · `
      + ((ownerId && getTeamName(ownerId)) || p.ob.owner)
      + (tierName ? ` · T${tierInfo.tier} ${tierName}` : '');
    g.appendChild(tip);
  };

  // What copies a waypoint: moved with the markers, but apart from pts and nodes, the objectives a pick chooses among.
  const copiers = [];
  const keyOf = new Map();
  for (const p of pts) {
    const g = svgEl('g', {
      transform: `translate(${p.x} ${p.y})`,
      tabindex: '0',
      role: 'button',
      'aria-pressed': 'false',
    });
    g.dataset.obj = p.meta.id;
    paintMarker(g, p);

    const pick = (e) => {
      e.stopPropagation();
      for (const n of nodes) {
        n.classList.toggle('is-selected', n === g);
        n.setAttribute('aria-pressed', n === g ? 'true' : 'false');
      }
      onSelect(p, match);
    };
    g.addEventListener('click', pick);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); }
    });
    markers.appendChild(g);
    nodes.push(g);
    if (WAYPOINT_AT[p.meta.id]) {
      const key = waypointKey(g, p);
      key.g.setAttribute('transform', `translate(${p.x} ${p.y})`);
      key.place();
      markers.appendChild(key.g);
      keyOf.set(g, key);
      copiers.push({ x: p.x, y: p.y, g: key.g });
    }
  }
  for (const spawn of SPAWN_AT[mapData.id] || []) {
    const [, x, y] = spawn;
    const g = spawnMark(spawn, y < minY + fullH / 2);
    g.setAttribute('transform', `translate(${x} ${y})`);
    markers.appendChild(g);
    copiers.push({ x, y, g });
  }
  svg.appendChild(markers);
  wrap.appendChild(svg);

  // ---- the focus ----------------------------------------------------
  // What a spec (focusMatches) picks stays as drawn, its marker a quarter bigger, its sector ringed in the
  // owner's colour; the rest goes a step darker. The ground is darkened by a black veil with the lit sectors
  // cut out (even-odd), not by a filter on a second terrain <image>, which would ask the server again; the
  // markers by .is-focused's brightness (css/maps.css), which gives the same pixels as the veil. Each sector
  // holds exactly one objective (wvw-static.js), so the marker names its sector. Rebuilt only when what it shows
  // moved, so the 30 s repaint leaves the screen as it was.
  let focus = null;
  let focusKey = '';
  const paintFocus = (spec) => {
    focus = spec || null;
    svg.classList.toggle('is-focused', !!focus);
    const litSectors = new Set();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const on = !!focus && focusMatches(focus, p.meta.id, String(p.ob.owner || 'neutral').toLowerCase(), p.ob.type);
      nodes[i].classList.toggle('is-lit', on);
      if (on && p.meta.sector_id) litSectors.add(p.meta.sector_id);
    }
    const lit = tinted.filter((t) => litSectors.has(t.id));
    const key = focus ? JSON.stringify(lit.map((t) => `${t.id} ${t.edge.getAttribute('class')}`)) : '';
    if (key === focusKey) return;
    focusKey = key;
    const old = svg.querySelector(':scope > .wvw-focus');
    if (old) old.remove();
    if (!focus) return;
    const layer = svgEl('g', { class: 'wvw-focus' });
    // Three times the frame each way: past any letterboxing of the viewBox.
    const outer = `M${minX - fullW} ${minY - fullH}h${fullW * 3}v${fullH * 3}h${-fullW * 3}z`;
    const holes = lit.map((t) => `M${t.points.replace(/ /g, 'L')}z`).join('');
    layer.appendChild(svgEl('path', { class: 'wvw-focus-veil', d: outer + holes, 'fill-rule': 'evenodd' }));
    const outline = svgEl('g', { class: 'wvw-focus-outline', 'stroke-width': edgeW * 0.44 * 2.4 });
    for (const t of lit) outline.appendChild(svgEl('polygon', { class: t.edge.getAttribute('class'), points: t.points }));
    layer.appendChild(outline);
    svg.insertBefore(layer, markers);
  };

  // ---- zoom and pan -------------------------------------------------
  // The viewBox is the camera. Markers are pinned to the ground but damped (MARKER_FOLLOW).
  const view = { x: minX, y: minY, w: fullW, h: fullH };

  // The full picture, once the terrain is drawn wider on screen than the lite one has pixels. Laid over the lite
  // one once the new node has loaded and a frame has shown both: swapping the href leaves the ground blank while
  // the file decodes. The node asks for the file again (a revalidation), hence waiting on its own load. Width
  // comes from a ResizeObserver, so a zoom never has to ask for layout.
  let shownWidth = 0;
  let upgrading = false;
  const upgradeTerrain = () => {
    if (!terrain || upgrading) return;
    const onScreen = shownWidth * (window.devicePixelRatio || 1) * (picture.w / view.w);
    if (onScreen <= LITE_WIDTH) return;
    upgrading = true;
    const full = new Image();
    full.src = picture.src;
    const lite = terrain;
    const swap = () => {
      const next = terrainAt(picture.src);
      next.addEventListener('load', () => {
        terrain = next;
        requestAnimationFrame(() => requestAnimationFrame(() => lite.remove()));
      }, { once: true });
      next.addEventListener('error', () => next.remove(), { once: true });
      svg.insertBefore(next, lite.nextSibling);
    };
    // A full picture that fails leaves the lite one where it is.
    if (full.decode) full.decode().then(swap, () => {});
    else full.onload = swap;
  };
  if (terrain && window.ResizeObserver) {
    new ResizeObserver((entries) => {
      shownWidth = entries[entries.length - 1].contentRect.width;
      upgradeTerrain();
    }).observe(svg);
  }

  // A new viewBox repaints the whole map. A one-pointer drag instead slides the picture already drawn, by a
  // transform on the svg painted SLIDE_MARGIN of its box past each edge (the wrap clips it), and sets the
  // viewBox on release or when that margin runs out.
  const SLIDE_MARGIN = 0.5;
  let slide = null;
  const drawn = { x: view.x, y: view.y };
  const draw = () => {
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
    drawn.x = view.x;
    drawn.y = view.y;
    const k = Math.pow(view.w / fullW, MARKER_FOLLOW);
    for (let i = 0; i < nodes.length; i++) {
      const p = pts[i];
      nodes[i].setAttribute('transform', `translate(${p.x} ${p.y}) scale(${k})`);
    }
    for (const { x, y, g } of copiers) g.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
  };
  // Draws the view in place; a drag still going on slides again from this picture.
  const apply = () => {
    if (slide && slide.live) {
      svg.style.transform = '';
      svg.style.clipPath = '';
      if (!svg.getAttribute('style')) svg.removeAttribute('style');
      svg.classList.remove('is-sliding');
    }
    slide = null;
    draw();
  };
  const settle = () => { if (slide && slide.live) apply(); slide = null; };
  // Read with no transform on: where the drawn view's corner is on screen, and its scale.
  const slideFrom = () => {
    const m = svg.getScreenCTM();
    const r = svg.getBoundingClientRect();
    return { left: m.e + m.a * drawn.x, top: m.f + m.d * drawn.y, kx: m.a, ky: m.d, mx: r.width * SLIDE_MARGIN, my: r.height * SLIDE_MARGIN, live: false };
  };
  const show = () => {
    const s = slide;
    // Whole device pixels, so the layer is never resampled; the view follows, so the release lands where the
    // picture already is.
    const dpr = window.devicePixelRatio || 1;
    let px = Math.round((drawn.x - view.x) * s.kx * dpr) / dpr;
    let py = Math.round((drawn.y - view.y) * s.ky * dpr) / dpr;
    view.x = drawn.x - px / s.kx;
    view.y = drawn.y - py / s.ky;
    if (!s.live) {
      if (!px && !py) return;
      s.live = true;
      svg.classList.add('is-sliding');
      svg.style.clipPath = `inset(${-s.my}px ${-s.mx}px)`;
    }
    if (Math.abs(px) > s.mx * 0.9 || Math.abs(py) > s.my * 0.9) {
      draw();
      px = 0;
      py = 0;
    }
    svg.style.transform = `translate(${px}px, ${py}px)`;
  };

  const clamp = () => {
    view.w = Math.min(fullW, Math.max(fullW / MAX_ZOOM, view.w));
    view.h = view.w * (fullH / fullW);
    view.x = Math.min(minX + fullW - view.w, Math.max(minX, view.x));
    view.y = Math.min(minY + fullH - view.h, Math.max(minY, view.y));
  };

  const zoomBy = (factor, cx, cy) => {
    const before = view.w;
    view.w = before * factor;
    clamp();
    // Keep the point under the cursor where it was.
    const scale = view.w / before;
    view.x = cx - (cx - view.x) * scale;
    view.y = cy - (cy - view.y) * scale;
    clamp();
    apply();
    upgradeTerrain();
  };

  // Through the SVG's own matrix, so the letterbox bands that `meet` leaves
  // beside the drawing in a short window are not counted as map.
  const atXY = (x, y) => {
    const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };
  const atEvent = (e) => atXY(e.clientX, e.clientY);

  // Tab to a marker the zoom has put out of sight, or cut by the edge, brings the view to it. Only the
  // keyboard: :focus-visible is false for a click, a tap or the press that starts a drag. Only a focus that
  // reaches a marker anew: the window getting its focus back fires focusin on the one still focused, and the
  // view must stay where the visitor left it.
  let focused = null;
  svg.addEventListener('focusout', () => { if (document.hasFocus()) focused = null; });
  svg.addEventListener('focusin', (e) => {
    const p = pts[nodes.indexOf(e.target)] || copiers.find(({ g }) => g === e.target);
    if (!p || e.target === focused || !e.target.matches(':focus-visible')) return;
    focused = e.target;
    // The browser scrolls the clipped wrapper to a focused marker on its own; the viewBox is the camera.
    wrap.scrollTop = 0;
    wrap.scrollLeft = 0;
    const to = focusViewTarget(p, e.target.getBBox(), view, fullW);
    if (!to) return;
    view.x = to.x;
    view.y = to.y;
    clamp();
    apply();
  });

  wrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = wheelZoom(e);
    if (factor === 1) return;
    settle();   // atEvent reads the screen matrix: with no slide on
    const at = atEvent(e);
    zoomBy(factor, at.x, at.y);
  }, { passive: false });

  // Pointers down on the map by id. One drags; two pinch, and one left of a pinch drags on without a jump.
  const down = new Map();
  let dragging = null;
  let pinching = false;
  // A press on a marker only becomes a drag past SLOP px (the
  // same distance the popover's tap-away uses to tell a drag); short of it the click still picks the objective.
  let armed = null;
  let swallowClick = false;
  let liftedAt = 0;
  const SLOP = 6;
  const startDrag = (e, at) => {
    dragging = { id: e.pointerId, at };
    wrap.classList.add('is-panning');
    try { wrap.setPointerCapture(e.pointerId); } catch { /* already gone */ }
  };
  const gap = () => {
    const [a, b] = [...down.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  wrap.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    armed = null;
    // The zoom controls live inside the map: a drag started here calls setPointerCapture on the wrapper, which
    // retargets the click to it, so the button's own click listener never runs.
    if (e.target.closest('.wvw-zoom, .wvw-hud, .wvw-hud-note')) return;
    // A first finger on a bare map: whatever pointer of its kind is still listed lost its pointerup, as when a
    // redraw removed the element the finger held.
    if (e.isPrimary) for (const [id, p] of down) if (p.type === e.pointerType) down.delete(id);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (down.size === 2) {
      // Whatever the first finger was doing, the pair takes over. The pinch reads the screen matrix: the slide
      // is set down first, so no engine's handling of a CSS transform in getScreenCTM can shift its anchor.
      settle();
      pinching = true;
      wrap.classList.add('is-panning');
      return;
    }
    if (down.size > 2) return;
    const at = atEvent(e);
    if (e.target.closest('.wvw-marker, .wvw-spawn')) {
      armed = { id: e.pointerId, cx: e.clientX, cy: e.clientY, at };
      return;
    }
    startDrag(e, at);
  });
  wrap.addEventListener('pointermove', (e) => {
    const was = down.get(e.pointerId);
    if (was && pinching) {
      const before = gap();
      down.set(e.pointerId, { ...was, x: e.clientX, y: e.clientY });
      const now = gap();
      // Zoom about the middle the fingers were around, then carry the ground under it to where the middle is now.
      const grabbed = atXY(before.x, before.y);
      zoomBy(before.d / now.d, grabbed.x, grabbed.y);
      const under = atXY(now.x, now.y);
      view.x += grabbed.x - under.x;
      view.y += grabbed.y - under.y;
      clamp();
      apply();
      return;
    }
    if (was) down.set(e.pointerId, { ...was, x: e.clientX, y: e.clientY });
    if (armed && e.pointerId === armed.id && Math.hypot(e.clientX - armed.cx, e.clientY - armed.cy) > SLOP) {
      const from = armed;
      armed = null;
      swallowClick = true;
      startDrag(e, from.at);
    }
    if (!dragging || e.pointerId !== dragging.id) return;
    if (!slide) slide = slideFrom();
    // Put the ground grabbed at pointerdown back under the cursor: dx, dy are the cursor's offset from the view's
    // corner in map units, independent of where view.x is now.
    const dx = (e.clientX - slide.left) / slide.kx;
    const dy = (e.clientY - slide.top) / slide.ky;
    view.x = dragging.at.x - dx;
    view.y = dragging.at.y - dy;
    clamp();
    show();
  });
  // Capture phase: the drag that began on a marker must not pick it when the pointer lifts.
  wrap.addEventListener('click', (e) => {
    if (!swallowClick) return;
    swallowClick = false;
    // The drag's own click comes within 100 ms of its pointerup, though other tasks may run between them; a later
    // click (a screen reader's, a script's) is not the drag's.
    if (e.timeStamp - liftedAt > 100) return;
    e.stopPropagation();
  }, true);
  const endDrag = (e) => {
    settle();
    armed = null;
    const had = down.delete(e.pointerId);
    liftedAt = e.timeStamp;
    if (pinching && had && down.size === 1) {
      pinching = false;
      const [id, p] = [...down][0];
      dragging = { id, at: atXY(p.x, p.y) };
      return;
    }
    if (down.size) return;
    pinching = false;
    if (!dragging) return;
    dragging = null;
    wrap.classList.remove('is-panning');
    try { wrap.releasePointerCapture(e.pointerId); } catch { /* already gone */ }
  };
  wrap.addEventListener('pointerup', endDrag);
  wrap.addEventListener('pointercancel', endDrag);

  const zoomBox = document.createElement('div');
  zoomBox.className = 'wvw-zoom';
  for (const [label, factor] of [['+', 1 / 1.35], ['\u2212', 1.35]]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-label', factor < 1 ? 'Zoom in' : 'Zoom out');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      zoomBy(factor, view.x + view.w / 2, view.y + view.h / 2);
    });
    zoomBox.appendChild(b);
  }
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = '\u2302';
  // Not "reset the view": in this mode reset is Friday night, and the
  // message a few lines down uses the word in exactly that sense.
  reset.setAttribute('aria-label', 'Recentre the map');
  reset.addEventListener('click', (e) => {
    e.stopPropagation();
    view.x = minX; view.y = minY; view.w = fullW; view.h = fullH;
    apply();
  });
  zoomBox.appendChild(reset);
  wrap.appendChild(zoomBox);

  // Says which half is missing. The map is drawn and readable either way: not an error state.
  const waiting = document.createElement('p');
  waiting.className = 'wvw-waiting';
  waiting.textContent = "Just after reset — ArenaNet hasn't published this map yet";
  waiting.hidden = owners.size > 0;
  wrap.appendChild(waiting);

  // Repaint from fresher objective data without rebuilding anything: same nodes, same viewBox, so the zoom
  // and the selected objective survive.
  wrap.applyLive = (freshMapData, isLive, freshMatch) => {
    if (freshMatch) match = freshMatch;
    owners = ownersOf(freshMapData, isLive);
    for (let i = 0; i < pts.length; i++) {
      // Back to Neutral when an owner goes away, rather than keeping the last one seen: a blank list mid-relink
      // must not leave a map claiming an ownership nobody asserts.
      pts[i].ob = owners.get(pts[i].meta.id) || blank(pts[i].meta);
      if (drawnFrom.get(nodes[i]) !== markerKey(pts[i])) {
        paintMarker(nodes[i], pts[i]);
        keyOf.get(nodes[i])?.place();
      }
    }
    waiting.hidden = owners.size > 0;
    const ownerNow = new Map();
    for (const p of pts) {
      if (p.meta.sector_id) ownerNow.set(p.meta.sector_id, p.ob.owner);
    }
    for (const t of tinted) {
      const owner = String(ownerNow.get(t.id) || 'neutral').toLowerCase();
      if (t.edge.getAttribute('class') === `own-${owner}`) continue;
      t.fill.setAttribute('class', `wvw-sector own-${owner}`);
      t.edge.setAttribute('class', `own-${owner}`);
    }
    paintFocus(focus);   // owners moved: who is lit may have too, in the same frame
  };

  // The ring on markers that changed hands without being repainted.
  wrap.ringChanged = () => {
    for (let i = 0; i < pts.length; i++) {
      const until = missedRingUntil(match.id, pts[i].meta.id);
      if (until && !nodes[i].querySelector('.wvw-ring')) {
        nodes[i].appendChild(missedRingMark(OBJ_SIZE[pts[i].ob.type] || 14, until));
      }
    }
  };
  // The same as a click on the marker.
  wrap.selectObjective = (id) => {
    const i = pts.findIndex((p) => p.meta.id === id);
    if (i >= 0) nodes[i].dispatchEvent(new MouseEvent('click'));
  };
  wrap.paintFocus = paintFocus;

  return wrap;
}


// ---- the score bar --------------------------------------------------
// One segment per side, as wide as that side's share of THIS map, not the match total (identical on all four
// tabs). The game's tick exists only at T3, so each objective counts the tick its type and tier paid before the
// War Score (BAR_TICK), the tier read from points_capture by BAR_CAPTURE (a value outside it counts as T0): it
// sums up who holds the map. A side that holds nothing shrinks out.
const BAR_TICK = Object.freeze({ Camp: [2, 3, 4, 5], Tower: [4, 6, 8, 10], Keep: [8, 12, 16, 20], Castle: [12, 16, 20, 24] });
const BAR_CAPTURE = Object.freeze({ Camp: [2, 10, 15, 25], Tower: [25, 125, 200, 250], Keep: [100, 200, 400, 500], Castle: [200, 250, 300, 400] });
function buildScoreBar(mapData, isLive) {
  if (!isLive || !mapData) return null;
  const sums = new Map(COLORS.map((c) => [c, 0]));
  for (const ob of mapData.objectives || []) {
    const ticks = BAR_TICK[ob.type];
    const key = String(ob.owner || '').toLowerCase();
    if (!ticks || !sums.has(key)) continue;
    sums.set(key, sums.get(key) + ticks[Math.max(0, BAR_CAPTURE[ob.type].indexOf(Number(ob.points_capture)))]);
  }
  const vals = COLORS.map((c) => sums.get(c));
  const total = vals.reduce((a, b) => a + b, 0);
  if (!total) return null;

  const bar = document.createElement('div');
  bar.className = 'wvw-scorebar';
  COLORS.forEach((c, i) => {
    // Not drawn at all: a zero-width span would leave its 2px separator hanging in empty bar.
    if (!vals[i]) return;
    const seg = document.createElement('span');
    seg.className = `wvw-scorebar-seg own-${c}`;
    // Percentages rather than flex-grow: flex would hand a share back to a side that has none.
    seg.style.width = `${(vals[i] / total) * 100}%`;
    bar.appendChild(seg);
  });
  return bar;
}

// ---- the map scoreboard ---------------------------------------------
// The four types the game's panel counts, smallest first, in its order.
const SCORE_TYPES = ['Camp', 'Tower', 'Keep', 'Castle'];

// What each side holds across the maps it is handed: the tick they add up to, and how many of each
// structure, from the objective lists the standings already fetched.
function tallyMaps(maps, isLive) {
  const by = new Map();
  for (const c of COLORS) by.set(c, { ppt: 0, counts: new Map() });
  const present = new Set();
  if (!isLive) return { by, types: [] };
  for (const m of maps || []) {
    for (const ob of (m && m.objectives) || []) {
      if (SCORE_TYPES.includes(ob.type)) present.add(ob.type);
      const row = by.get(String(ob.owner || '').toLowerCase());
      if (!row) continue;
      row.ppt += Number(ob.points_tick || 0);
      if (SCORE_TYPES.includes(ob.type)) {
        row.counts.set(ob.type, (row.counts.get(ob.type) || 0) + 1);
      }
    }
  }
  return { by, types: SCORE_TYPES.filter((t) => present.has(t)) };
}

// ---- the focus: a team, a type, or a few objectives lit on the map ----
// A spec is { ids: [objective ids] } or { color, type }, either of the two may be null. The board picks
// { color, type }; a chip of the "What happened" block lights { ids } while pointed at.
const FOCUS_TAP_MS = 2500;   // a tapped chip's objective stays lit this long
const FOCUS_COLOR_WORD = Object.freeze({ red: 'Red', blue: 'Blue', green: 'Green' });
const FOCUS_TYPE_PLURAL = Object.freeze({ Camp: 'camps', Tower: 'towers', Keep: 'keeps', Castle: 'castles' });

// Set while a tier's maps are open: lets go of the board's pick and says whether there was one. Esc does that first and
// closes the popover only on the next press, so it runs before popover.js's listener, in capture.
let mapFocusEscape = null;
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !mapFocusEscape || !mapFocusEscape()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

// owner is lower case ('blue'), type the API's ('Tower').
function focusMatches(spec, id, owner, type) {
  if (spec.ids) return spec.ids.includes(id);
  return (!spec.color || owner === spec.color) && (!spec.type || type === spec.type);
}

// Whether a read may paint: one older than what is painted does not, unless its body is from our copy and
// is further along than the match on screen.
function readMayPaint(seq, paintedSeq, body, liveMatch) {
  return seq >= paintedSeq || (latestBodyAt.has(body) && matchIsBehind(liveMatch, body));
}

// How many objectives spec lights on each of the maps in `available` (type -> count), by focusMatches
// and the owners the markers use, over the newest body.
function countFocusByMap(spec, available, liveMatch, byType, catalogue) {
  const n = new Map();
  const live = matchIsLive(liveMatch);
  for (const type of available) {
    const data = (liveMatch.maps || []).find((m) => m.type === type) || byType.get(type);
    const held = new Map(((live && data && data.objectives) || []).map((o) => [o.id, o]));
    let c = 0;
    for (const meta of catalogue.values()) {
      if (!data || meta.map_id !== data.id || MAP_SKIP_TYPES.has(meta.type)) continue;
      const ob = held.get(meta.id);
      if (focusMatches(spec, meta.id, String((ob && ob.owner) || 'neutral').toLowerCase(), meta.type)) c++;
    }
    n.set(type, c);
  }
  return n;
}

// The map a board click sends the view to when the current one has none: the one with the most (a tie:
// the first in `available`), or null; `also` when more than one map has some. A current map with some stays.
function focusMoveTarget(counts, current, available) {
  if (counts.get(current) > 0) return { moveTo: null, also: false };
  const have = available.filter((t) => counts.get(t) > 0);
  const moveTo = have.reduce((best, t) => (!best || counts.get(t) > counts.get(best) ? t : best), null);
  return { moveTo, also: have.length > 1 };
}

// The board's note under a pick: ['None on any map right now'], [[type, count], ...] for the other maps
// when a click moved the view (`also`), or null for no note.
function focusNoteParts(counts, also, current, available) {
  let sum = 0;
  for (const c of counts.values()) sum += c;
  if (!sum) return ['None on any map right now'];
  if (!also) return null;
  const others = available.filter((t) => t !== current && counts.get(t) > 0);
  return others.length ? others.map((t) => [t, counts.get(t)]) : null;
}

const FOCUS_EDGE = 0.1;

// Where the view goes when Tab reaches a marker: null if its drawn box (box, in its own units, scaled
// around its point p by the zoom) is inside the view with FOCUS_EDGE of the view's width to spare on every
// side, else the view's new corner, centred on p (the caller clamps it).
function focusViewTarget(p, box, view, fullW) {
  const k = Math.pow(view.w / fullW, MARKER_FOLLOW);
  const m = view.w * FOCUS_EDGE;
  if (p.x + box.x * k >= view.x + m && p.x + (box.x + box.width) * k <= view.x + view.w - m
    && p.y + box.y * k >= view.y + m && p.y + (box.y + box.height) * k <= view.y + view.h - m) return null;
  return { x: p.x - view.w / 2, y: p.y - view.h / 2 };
}

// "Blue only", "Blue towers", "Towers only".
function focusWords(pick) {
  const color = pick.color ? FOCUS_COLOR_WORD[pick.color] || '' : '';
  const types = pick.type ? FOCUS_TYPE_PLURAL[pick.type] || '' : '';
  if (color && types) return `${color} ${types}`;
  if (color) return `${color} only`;
  return `${types.charAt(0).toUpperCase()}${types.slice(1)} only`;
}

// What a board element picks: anywhere on a row the team, a cell the team and the type, a column header the type.
function boardSpec(el) {
  return { color: el.dataset.focusColor || null, type: el.dataset.focusType || null };
}
const boardSpecKey = (spec) => `${spec.color || ''}|${spec.type || ''}`;

// Pointing at the board previews what a click there would pick. key: the element previewed ('' none),
// skip: the one just clicked, which has no preview until the pointer leaves it; k: the one under the pointer.
// act: 'show' (preview k), 'end' (put the pick back) or null.
function boardPreviewStep({ key, skip }, k) {
  if (!k) return { key: '', skip: '', act: key ? 'end' : null };
  if (k === skip) return { key: '', skip, act: key ? 'end' : null };
  if (k === key) return { key, skip: '', act: null };
  return { key: k, skip: '', act: 'show' };
}

// The team the map's bar follows: the previewed spec's when it asks for the bar and has a team, else the pick's.
function focusBarTeam(pick, spot) {
  if (spot && spot.bar && spot.spec.color) return spot.spec.color;
  return (pick && pick.color) || null;
}

// The board's header label without a pick: under one map's numbers (paintSkirmish) it says whose its own are; on a
// phone the name column is a few letters wide, so it says "Held". The query matches maps.css.
const BOARD_PHONE = window.matchMedia('(max-width:480px)');
const heldWords = (board) => {
  if (board.classList.contains('is-all')) return 'All maps';
  return BOARD_PHONE.matches ? 'Held' : 'Objectives held';
};
BOARD_PHONE.addEventListener('change', () => {
  for (const l of document.querySelectorAll('.wvw-board-head .wvw-board-team')) {
    if (!l.querySelector('.wvw-focus-pill')) l.textContent = heldWords(l.closest('.wvw-board'));
  }
});

// The chosen row, cell or column marked, and the label "Objectives held" turned into the button that clears it.
// Called after every paintMapBoard, which rebuilds the board.
function paintBoardFocus(board, pick, clear) {
  const on = (el, yes) => {
    el.classList.toggle('is-picked', yes);
    if (el.getAttribute('role') === 'button') el.setAttribute('aria-pressed', yes ? 'true' : 'false');
  };
  for (const el of board.querySelectorAll('[data-focus-color], [data-focus-type]')) {
    const color = el.dataset.focusColor || null;
    const type = el.dataset.focusType || null;
    on(el, !!pick && pick.color === color && pick.type === type);
  }
  // The row's name says the row is picked, for a screen reader too.
  for (const row of board.querySelectorAll('.wvw-board-row[data-focus-color]')) {
    const name = row.querySelector('.wvw-board-team');
    if (name) on(name, row.classList.contains('is-picked'));
  }
  const head = board.querySelector('.wvw-board-head');
  const label = head && head.querySelector('.wvw-board-team');
  if (!label) return;
  head.classList.toggle('has-pick', !!pick);
  const pill = label.querySelector('.wvw-focus-pill');
  if (!pick) {
    if (pill || label.textContent !== heldWords(board)) label.textContent = heldWords(board);
    return;
  }
  const words = focusWords(pick);
  if (pill && pill.dataset.words === words) return;
  label.textContent = '';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'wvw-focus-pill';
  b.dataset.words = words;
  if (pick.color) {
    const dot = document.createElement('span');
    dot.className = `wvw-focus-dot own-${pick.color}`;
    dot.setAttribute('aria-hidden', 'true');
    b.appendChild(dot);
  }
  const text = document.createElement('span');
  text.className = 'wvw-focus-words';
  text.textContent = words;
  const x = document.createElement('span');
  x.className = 'wvw-focus-x';
  x.setAttribute('aria-hidden', 'true');
  x.textContent = '\u2715';
  b.append(text, x);
  b.setAttribute('aria-label', `Showing ${words}. Show everything again`);
  b.title = `Showing ${words} \u2014 click to show everything`;
  b.addEventListener('click', (e) => { e.stopPropagation(); clear(); });
  label.appendChild(b);
}

// One row per side, the leader on top, totalled over the whole match (the bar over the map is this map,
// the board is the war). Sorting by tick can swap rows on the 30 s refresh, so each carries the team
// colour as well as the name.
function paintMapBoard(board, match, isLive) {
  board.textContent = '';
  const { by, types } = tallyMaps(match && match.maps, isLive);
  const rows = COLORS.map((c) => ({ color: c, ...by.get(c) }));
  if (!isLive || !rows.some((r) => r.ppt || r.counts.size)) {
    board.hidden = true;
    return;
  }
  board.hidden = false;
  // Ties keep the fixed colour order, so a 0-0 map does not shuffle on every refresh.
  rows.sort((a, b) => (b.ppt - a.ppt) || (COLORS.indexOf(a.color) - COLORS.indexOf(b.color)));

  const grid = `repeat(${types.length}, var(--board-cell))`;

  // The header the game's panel has too, with the column names filled in.
  const head = document.createElement('div');
  head.className = 'wvw-board-row wvw-board-head';
  const headLabel = document.createElement('span');
  headLabel.className = 'wvw-board-team';
  headLabel.textContent = heldWords(board);
  head.appendChild(headLabel);
  const headCells = document.createElement('span');
  headCells.className = 'wvw-board-counts';
  headCells.style.gridTemplateColumns = grid;
  for (const type of types) {
    const h = document.createElement('span');
    h.textContent = type;
    h.dataset.focusType = type;
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    h.title = `Show only the ${FOCUS_TYPE_PLURAL[type] || type} on the map`;
    headCells.appendChild(h);
  }
  head.appendChild(headCells);
  const headPpt = document.createElement('span');
  headPpt.className = 'wvw-board-ppt';
  headPpt.textContent = 'PPT';
  // Every map added up, not this one: the bar over the map is the per-map reading.
  headPpt.title = 'Points per tick, every map added up';
  head.appendChild(headPpt);
  board.appendChild(head);

  for (const r of rows) {
    const line = document.createElement('div');
    line.className = `wvw-board-row own-${r.color}`;
    line.dataset.focusColor = r.color;

    const name = document.createElement('span');
    name.className = 'wvw-board-team';
    const teamId = matchTeamId(match, r.color);
    name.textContent = teamId ? getTeamName(teamId) : r.color;
    name.title = name.textContent;
    name.setAttribute('role', 'button');
    name.tabIndex = 0;
    line.appendChild(name);

    const counts = document.createElement('span');
    counts.className = 'wvw-board-counts';
    counts.style.gridTemplateColumns = grid;
    for (const type of types) {
      const n = r.counts.get(type) || 0;
      const cell = document.createElement('span');
      // Zero still gets its cell so the columns line up across the rows. Faded almost out, as the game does.
      cell.className = n ? 'wvw-board-cell' : 'wvw-board-cell is-none';
      const src = markerIcon(type, r.color);
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.width = 22;
        img.height = 22;
        cell.appendChild(img);
      }
      // Beside the icon, not under it: stacked, three rows push the popover into a scrollbar.
      const n_ = document.createElement('b');
      n_.textContent = String(n);
      cell.appendChild(n_);
      cell.title = `${n} ${type}${n === 1 ? '' : 's'}`;
      cell.dataset.focusColor = r.color;
      cell.dataset.focusType = type;
      cell.setAttribute('role', 'button');
      cell.tabIndex = 0;
      cell.setAttribute('aria-label', `${name.textContent}: ${cell.title}`);
      counts.appendChild(cell);
    }
    line.appendChild(counts);

    const ppt = document.createElement('span');
    ppt.className = 'wvw-board-ppt';
    ppt.textContent = `+${r.ppt}`;
    ppt.title = `${getTeamName(matchTeamId(match, r.color))}`
      + ` earns ${r.ppt} points per tick, every map added up`;
    line.appendChild(ppt);

    board.appendChild(line);
  }
}

// ---- the detail panel ------------------------------------------------
// How far along the next tier is, as x/y with a bar. The bar fills to the same fraction the numbers state;
// it is not progress within the current tier. At the top it says "max" and drops the bar but keeps the icon.
function yakCell(t) {
  const cell = document.createElement('span');
  cell.className = 'wvw-yakcell';

  // The game's caravan icon says what the pair of numbers counts in a column this narrow.
  const line = document.createElement('span');
  line.className = 'wvw-yaknum';
  const icon = document.createElement('img');
  icon.src = 'assets/icons/Event_Caravan.webp';
  // At the top tier the row label already says "Yaks", so the icon is decoration. On the way up the label
  // names the tier, and the icon is what says what is being counted.
  icon.alt = t.next ? 'yaks' : '';
  icon.width = 15;
  icon.height = 15;
  line.appendChild(icon);
  const n = document.createElement('b');
  n.textContent = t.next ? `${t.yaks}/${t.next.at}` : `${t.yaks} — max`;
  line.appendChild(n);
  cell.appendChild(line);

  // No bar at the top tier: a full bar reads as progress towards something that is not there.
  if (t.next) {
    const track = document.createElement('span');
    track.className = 'wvw-yakbar';
    const fill = document.createElement('i');
    fill.style.width = `${Math.min(100, (t.yaks / t.next.at) * 100)}%`;
    track.appendChild(fill);
    cell.appendChild(track);
  }

  const left = t.next ? Math.max(0, t.next.at - t.yaks) : 0;
  cell.title = t.next
    ? `${left} more dolyak${left === 1 ? '' : 's'} to ${t.next.name}`
      + ' — and the count resets to zero if it flips'
    : `Fully upgraded on ${t.yaks} dolyaks — the count resets to zero`
      + ' if it flips';
  return cell;
}

function row(dl, label, value, cls) {
  const wrap = document.createElement('div');
  wrap.className = 'wvw-row';
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  if (cls) dd.className = cls;
  if (value instanceof Node) dd.appendChild(value); else dd.textContent = value;
  wrap.appendChild(dt);
  wrap.appendChild(dd);
  dl.appendChild(wrap);
}

// Breaks the list into the three questions it answers: whose it is, what it pays, how upgraded it is.
function group(dl, label) {
  const h = document.createElement('div');
  h.className = 'wvw-group';
  h.textContent = label;
  dl.appendChild(h);
}

function renderObjectiveDetail(panel, p, match) {
  const { ob, meta } = p;
  // Everything the panel draws from the data except the clock-driven "For" text. An identical key keeps the DOM, and
  // with it a text selection the reader is about to copy; only the "For" text is rewritten in place.
  const ownerNow = String(ob.owner || '').toLowerCase();
  const tierNow = objectiveTier(meta, ob);
  const agoNow = flippedAgo(ob.last_flipped);
  const key = JSON.stringify([ob, meta.name, tierNow && [tierNow.tier, tierNow.name, tierNow.yaks, tierNow.next],
    COLORS.includes(ownerNow) ? getTeamName(matchTeamId(match, ownerNow)) : null, agoNow !== null,
    (Array.isArray(ob.guild_upgrades) ? ob.guild_upgrades : []).map((id) => tacticCatalogue && tacticCatalogue.get(id))]);
  if (panel.querySelector('.wvw-detail-name') && panel.dataset.key === key && panel.dataset.showing === String(ob.id)) {
    const agoEl = panel.querySelector('.wvw-ago');
    if (agoEl && agoNow !== null) agoEl.textContent = agoNow;
    return;
  }
  panel.dataset.key = key;
  panel.textContent = '';
  // Which objective this shows, so a fetch that lands late cannot repaint over a different one.
  panel.dataset.showing = String(ob.id);

  const name = document.createElement('div');
  name.className = 'wvw-detail-name';
  // The same shields the map draws, in the same tier colour.
  const tierInfo = objectiveTier(meta, ob);
  if (tierInfo && tierInfo.tier > 0) {
    const chip = document.createElement('span');
    chip.className = `wvw-tierchip tierchip-${tierInfo.tier}`;
    // The number stays, as in the row below and the marker's tooltip: "T3" is how the mode is spoken.
    chip.title = `T${tierInfo.tier} ${tierInfo.name}`;
    for (let i = 0; i < tierInfo.tier; i++) chip.appendChild(document.createElement('i'));
    name.appendChild(chip);
  }
  name.appendChild(document.createTextNode(meta.name || ob.id));
  panel.appendChild(name);

  const ownerColor = String(ob.owner || '').toLowerCase();
  const owned = COLORS.includes(ownerColor);
  const ownCls = owned ? `wvw-owner own-${ownerColor}` : null;

  // The type carries the very marker the map draws, in the holder's colour.
  const type = document.createElement('div');
  type.className = 'wvw-detail-type';
  const tsrc = markerIcon(ob.type, ownerColor);
  if (tsrc) {
    const timg = document.createElement('img');
    timg.src = tsrc;
    timg.alt = '';
    timg.width = 18;
    timg.height = 18;
    type.appendChild(timg);
  }
  type.appendChild(document.createTextNode(ob.type));
  panel.appendChild(type);

  const dl = document.createElement('dl');
  const teamId = owned ? matchTeamId(match, ownerColor) : null;

  group(dl, 'Held by');
  row(dl, 'Team', teamId ? getTeamName(teamId) : (ob.owner || 'Nobody'), ownCls);
  const ago = flippedAgo(ob.last_flipped);
  if (ago) row(dl, 'For', ago, 'wvw-ago');
  const claimCell = document.createElement('span');
  if (ob.claimed_by) {
    claimCell.className = 'wvw-claimed';
    claimCell.textContent = 'loading…';
    // guildEmblem keeps one lookup per guild, shared with the markers.
    guildEmblem(ob.claimed_by).then(({ info, layers }) => {
      claimCell.textContent = '';
      if (layers.length) {
        // An SVG rather than an img, because the layers are tinted and stacked: the marker's drawing at a fifth
        // of the size, with its own defs and ids since it lives outside the map's SVG.
        const svg = svgEl('svg', { class: 'wvw-emblem', viewBox: '0 0 1 1' });
        const defs = svgEl('defs', {});
        svg.appendChild(defs);
        paintEmblem(svg, layers, { x: 0, y: 0, w: 1, h: 1 },
          emblemFilterFactory(defs, `wvw-panel-emblem-${++plotSerial}`));
        claimCell.appendChild(svg);
      }
      claimCell.appendChild(document.createTextNode(`[${info.tag}] ${info.name}`));
    }).catch(() => {
      claimCell.textContent = 'claimed, name unavailable';
      // guildEmblem forgets a failed lookup: dropping the key lets the next read ask again.
      if (panel.dataset.showing === String(ob.id)) delete panel.dataset.key;
    });
  } else {
    claimCell.textContent = 'unclaimed';
  }
  row(dl, 'Guild', claimCell);

  group(dl, 'Worth');
  if (ob.points_tick > 0) row(dl, 'Per tick', `+${ob.points_tick}`, ownCls);
  row(dl, 'On capture', String(ob.points_capture ?? 0));

  group(dl, 'Upgrade');
  // The game's own names for the tiers, straight out of the API.
  if (tierInfo) {
    // No "of 3": every objective in the mode has exactly three tiers.
    row(dl, 'Now', tierInfo.tier ? `T${tierInfo.tier} ${tierInfo.name}` : 'Not upgraded');
  }
  if (tierInfo && tierInfo.next) {
    row(dl, `To ${tierInfo.next.name}`, yakCell(tierInfo));
  } else if (tierInfo) {
    row(dl, 'Yaks', yakCell(tierInfo));
  } else {
    row(dl, 'Yaks delivered', String(ob.yaks_delivered ?? 0));
  }

  panel.appendChild(dl);

  // What the holding guild chose to install, not the automatic tier upgrades. One field carries two kinds: an
  // improvement is bought once and is simply on; a tactic sits in a slot waiting for supply and a press, which
  // is what an attack has to time around. So each gets a heading, tactics first, as the game splits them. The
  // API types both "Claimable" and, as far as we read it, separates them only by the cost item's name ending in
  // "Tactic" or "Improvement". Anything matching neither is listed with the tactics, so a new kind still shows up.
  const isImprovement = (t) => {
    const cost = t && (t.costs || [])[0];
    return !!cost && /\bImprovement$/i.test(cost.name || '');
  };
  const installed = Array.isArray(ob.guild_upgrades) ? ob.guild_upgrades : [];

  // The catalogue is fetched once for the match when the popover opens, so a later install would show as a
  // bare "Upgrade 379". Fetched on sight instead; the panel repaints when it lands. The second check is
  // the brake: a repaint that changes nothing would ask again for ever.
  const unknown = installed.filter((id) => !(tacticCatalogue && tacticCatalogue.has(id)));
  if (unknown.length) {
    getTacticCatalogue(unknown).then(() => {
      if (panel.dataset.showing !== String(ob.id)) return;
      // A dropped request un-asks its ids; only those may be tried again, or a declined id repaints every read.
      if (unknown.some((id) => !tacticAsked.has(id) && !tacticCatalogue.has(id))) delete panel.dataset.key;
      if (!unknown.some((id) => tacticCatalogue.has(id))) return;
      renderObjectiveDetail(panel, p, match);
    });
  }

  const tactics = [];
  const improvements = [];
  for (const id of installed) {
    const t = tacticCatalogue && tacticCatalogue.get(id);
    (isImprovement(t) ? improvements : tactics).push(id);
  }

  // One container, so the two lists can sit side by side when css/maps.css finds room.
  const cols = document.createElement('div');
  cols.className = 'wvw-upgrade-cols';

  const listUpgrades = (label, ids) => {
    if (!ids.length) return;
    const group = document.createElement('div');
    const heading = document.createElement('div');
    heading.className = 'wvw-upgrade-tier';
    heading.textContent = `${label} (${ids.length})`;
    group.appendChild(heading);
    const ul = document.createElement('ul');
    ul.className = 'wvw-upgrades';
    for (const id of ids) {
      const t = tacticCatalogue && tacticCatalogue.get(id);
      const li = document.createElement('li');
      const src = upgradeIcon(t && t.icon);
      if (src) {
        const img = document.createElement('img');
        img.src = src;
        img.alt = '';
        img.loading = 'lazy';
        li.appendChild(img);
      }
      li.appendChild(document.createTextNode(t ? t.name : `Upgrade ${id}`));
      if (t && t.description) li.title = t.description;
      ul.appendChild(li);
    }
    group.appendChild(ul);
    cols.appendChild(group);
  };
  // Tactics first, so the column that collapses to the top row on a narrow screen is read first.
  listUpgrades('Tactics', tactics);
  listUpgrades('Improvements', improvements);
  if (cols.childElementCount) panel.appendChild(cols);
}

// ---- the "What happened" block (its state: js/maps-early.js) -------------
const missedHhmm = hourText;

// " yesterday" (to follow the hour) when `ms` falls on the calendar day before `ref`'s, in the visitor's clock.
function missedDay(ms, ref) {
  const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  return Math.round((day(ref) - day(ms)) / 86400000) === 1 ? ' yesterday' : '';
}

// "05:03–05:33 PM" rather than "05:03 PM–05:33 PM" when both share the suffix;
// "03:00 PM yesterday–12:00 PM" keeps both, the suffix being no longer the same day's.
function missedSpan(a, b) {
  const day = missedDay(a, b);
  const x = missedHhmm(a);
  const y = missedHhmm(b);
  if (day) return `${x}${day}\u2013${y}`;
  const sx = /\s?[^\p{Nd}:\s]+$/u.exec(x);
  const sy = /\s?[^\p{Nd}:\s]+$/u.exec(y);
  if (sx && sy && sx[0] === sy[0]) return `${x.slice(0, -sx[0].length)}\u2013${y}`;
  return `${x}\u2013${y}`;
}

function missedFullName(objId) {
  const meta = objectiveCatalogue && objectiveCatalogue.get(objId);
  return String((meta && meta.name) || objId).trim();
}

// A name that fits a chip: "SM", "Garrison", "Bay", "Hills", or the first word.
function missedShortName(objId) {
  const name = missedFullName(objId);
  if (Object.prototype.hasOwnProperty.call(MISSED_SHORT_NAME, name)) return MISSED_SHORT_NAME[name];
  if (/ Bay$/.test(name)) return 'Bay';
  if (/ Hills$/.test(name)) return 'Hills';
  const words = name.split(/\s+/);
  if (name.length <= 12 || words.length === 1) return name;
  return words[0] === 'The' || words[0] === 'Temple' ? words.slice(0, 2).join(' ') : words[0];
}

function missedEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function missedImg(src, size) {
  const img = missedEl('img');
  img.src = src;
  img.alt = '';
  img.width = size;
  img.height = size;
  return img;
}

// A silver tower: the game's tower icon is a grey disc at this size.
function missedTower() {
  const svg = svgEl('svg', { viewBox: '0 0 16 16', width: 12, height: 12, 'aria-hidden': 'true' });
  svg.appendChild(svgEl('path', { fill: 'currentColor', 'fill-rule': 'evenodd',
    d: 'M3 1.5h2.4v2h1.4v-2h2.4v2h1.4v-2H13v4.2l-1.6 1.4V15H4.6V7.1L3 5.7zM6.8 15v-3.2a1.2 1.2 0 0 1 2.4 0V15z' }));
  return svg;
}

// A 16 px chevron, pointing down; the CSS turns it up while the block is open.
function missedChevron() {
  const svg = svgEl('svg', { class: 'wvw-missed-chev', viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true' });
  svg.appendChild(svgEl('path', { d: 'M3.5 6 8 10.5 12.5 6', fill: 'none', stroke: 'currentColor',
    'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  return svg;
}

// The pulsing ring on a marker; recreated with the marker, as riBadge is.
function missedRingMark(r, until) {
  const g = svgEl('g', { class: 'wvw-ring' });
  g.appendChild(svgEl('circle', { class: 'wvw-ring-a', r: r * 1.25 }));
  g.appendChild(svgEl('circle', { class: 'wvw-ring-b', r: r * 1.25 }));
  setTimeout(() => g.remove(), Math.max(0, until - Date.now()) + 500);
  return g;
}

function missedChip(c, here, goTo, spot) {
  const map = MAP_TAB_NAME[c.map] || c.map;
  const b = missedEl('button', `wvw-chip own-${c.to}${here ? '' : ' is-other'}`);
  b.type = 'button';
  b.dataset.obj = c.id;
  b.dataset.map = c.map;
  const src = markerIcon(c.type, c.to);
  if (src) b.appendChild(missedImg(src, 16));
  b.appendChild(missedEl('span', '', missedShortName(c.id)));
  // Who held it before: a dot in that colour.
  const from = missedEl('span', `wvw-chip-from own-${c.from}`);
  from.setAttribute('aria-hidden', 'true');
  b.appendChild(from);
  const words = `${missedFullName(c.id)} (${map}): taken by ${c.toName} from ${c.fromName}`;
  b.title = words;
  b.setAttribute('aria-label', words);
  b.addEventListener('click', (e) => { e.stopPropagation(); goTo(c.map, c.id); });
  // Pointed at or focused, its objective is lit on the map (on its own tab).
  const on = () => spot({ ids: [c.id] }, { map: c.map, el: b });
  const off = () => spot(null, { el: b });
  b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') on(); });
  b.addEventListener('pointerleave', off);
  b.addEventListener('focus', on);
  b.addEventListener('blur', off);
  return b;
}

// A list rebuilt under the keyboard drops its focus to <body>: what was held is named by its role and the map or
// objective it points at, and gets the focus back once rebuilt.
const heldName = (el) => [el.classList[0], el.dataset.obj, el.dataset.map, el.dataset.pane].join('|');
function keepFocus(root, rebuild) {
  const el = document.activeElement;
  const had = el && el !== root && root.contains(el) ? heldName(el) : null;
  rebuild();
  if (!had || root.contains(document.activeElement)) return;
  const back = [...root.querySelectorAll('button, [tabindex]')].find((b) => heldName(b) === had);
  if (back) back.focus({ preventScroll: true });
}

// The block itself, at the top of the right-hand column. view: { matchId, side, type, goTo, spot, repaint }.
// Rebuilt only when what it shows moved.
function paintMissed(view) { keepFocus(view.side, () => paintMissedNow(view)); }
function paintMissedNow(view) {
  let box = view.side.querySelector('.wvw-missed:not(.is-leaving)');
  // Held by the mouse over it (a phone keeps :hover on the tapped element) or by a keyboard focus inside it;
  // a focus left by a click is not held. The one-second repaint lets go once neither is there.
  const kept = missedNotes.get(view.matchId);
  const focused = document.activeElement;
  if (kept) kept.held = !!box && (box.matches(':hover') || (box.contains(focused) && focused.matches(':focus-visible')));
  const note = missedNoteFor(view.matchId);
  const shown = note && missedView(note);
  if (!note || (!shown.changes.length && !shown.kills)) {
    if (box) {
      // Removed 200 ms on, after keepFocus has looked: a focus inside would fall to <body>.
      if (box.contains(document.activeElement)) view.side.querySelector('.wvw-subtab[data-pane="captures"]')?.focus({ preventScroll: true });
      box.classList.add('is-leaving');
      setTimeout(() => box.remove(), 200);
    }
    return;
  }
  const narrow = window.matchMedia(MISSED_NARROW).matches;
  // Folded on a phone until asked; open beside the map until hidden.
  const open = narrow ? note.open : note.wideOpen;
  const key = JSON.stringify([view.type, shown.since, shown.end, shown.sure, narrow, open, [...note.moreMaps].sort(),
    shown.perMap, shown.changes.map((c) => c.id), shown.kills]);
  if (box && box.dataset.key === key) return;
  if (!box) {
    box = missedEl('section', 'wvw-missed');
    view.side.insertBefore(box, view.side.firstChild);
  }
  box.dataset.key = key;
  box.dataset.kind = note.kind;
  box.textContent = '';
  box.classList.toggle('is-open', open);

  const away = note.kind === 'return';
  const span = shown.sure ? missedSpan(shown.since, shown.end) : `since before ${missedHhmm(shown.since)}${missedDay(shown.since, shown.end)}`;
  const changes = shown.changes;

  const head = missedEl('button', 'wvw-missed-head');
  head.type = 'button';
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
  const title = missedEl('span', 'wvw-group wvw-missed-title');
  title.append(`${away ? 'What you missed' : 'What happened'} · `, missedEl('span', 'wvw-missed-time', span));
  head.appendChild(title);
  const counts = missedEl('span', 'wvw-missed-counts');
  const badge = (n, cls, icon, words) => {
    const b = missedEl('span', `wvw-missed-count ${cls}`);
    b.appendChild(icon ? missedImg(icon, 12) : missedTower());
    b.append(String(n));
    b.setAttribute('aria-label', words);
    counts.appendChild(b);
  };
  if (shown.kills) badge(shown.kills, 'is-kills', 'assets/icons/Event_Swords.webp', `${shown.kills} kill${shown.kills === 1 ? '' : 's'}`);
  if (changes.length) {
    badge(changes.length, 'is-objectives', null,
      `${changes.length} objective${changes.length === 1 ? '' : 's'} changed hands`);
  }
  if (counts.firstChild) title.append(' ', counts);
  head.appendChild(missedChevron());
  head.addEventListener('click', (e) => {
    e.stopPropagation();
    if (narrow) note.open = !open; else note.wideOpen = !open;
    note.moreMaps.clear();
    view.repaint();
  });
  box.appendChild(head);
  if (!open) return;

  const sub = missedEl('p', 'wvw-missed-sub',
    away ? 'While this tab was in the background' : 'While the game sent no updates');
  // One row per map that had a change or a kill, in MAP_TAB_NAME's order: its name (a button to its tab), its kills,
  // then its chips. The open map's chips are normal, the others a little quieter.
  const kills = new Map(shown.perMap.map((m) => [m.type, m.n]));
  const rows = [];
  for (const type of Object.keys(MAP_TAB_NAME)) {
    const list = changes.filter((c) => c.map === type);
    if (!list.length && !kills.has(type)) continue;
    const mapName = MAP_TAB_NAME[type];
    const here = type === view.type;
    const row = missedEl('div', `wvw-missed-row tint-${MISSED_MAP_TINT[type] || 'neutral'}${here ? '' : ' is-other'}`);
    const top = missedEl('div', 'wvw-missed-rowhead');
    const name = missedEl('button', 'wvw-missed-mapname');
    name.type = 'button';
    name.dataset.map = type;
    name.title = `Open ${mapName}`;
    name.appendChild(missedEl('span', `dot dot-${MISSED_MAP_TINT[type] || 'neutral'}`));
    name.append(mapName);
    name.addEventListener('click', (e) => { e.stopPropagation(); view.goTo(type, null, false); });
    top.appendChild(name);
    if (kills.has(type)) {
      const n = kills.get(type);
      const k = missedEl('span', 'wvw-missed-kills');
      k.setAttribute('aria-label', `${n} kill${n === 1 ? '' : 's'} on ${mapName}`);
      k.appendChild(missedEl('b', 'wvw-missed-killn', String(n)));
      k.append(n === 1 ? ' kill' : ' kills');
      top.appendChild(k);
    }
    row.appendChild(top);
    if (list.length) {
      const chips = missedEl('div', 'wvw-chips');
      const room = note.moreMaps.has(type) ? list.length : narrow ? MISSED_CHIPS_NARROW : MISSED_CHIPS_WIDE;
      for (const c of list.slice(0, room)) chips.appendChild(missedChip(c, here, view.goTo, view.spot));
      const hidden = list.length - Math.min(list.length, room);
      if (hidden > 0) {
        const more = missedEl('button', 'wvw-chip wvw-chip-more', `+${hidden}`);
        more.type = 'button';
        more.dataset.map = type;
        more.setAttribute('aria-label', `Show ${hidden} more on ${mapName}`);
        more.addEventListener('click', (e) => { e.stopPropagation(); note.moreMaps.add(type); view.repaint(); });
        chips.appendChild(more);
      }
      row.appendChild(chips);
    }
    rows.push(row);
  }
  const body = missedEl('div');
  // Rows first on every width: on a phone they are what a tap opened it for.
  const parts = narrow ? [...rows, sub] : [sub, ...rows];
  for (const p of parts) body.appendChild(p);
  box.appendChild(body);
}

// The open map's kills and deaths this skirmish, over the board: `s` is latestSkirmishFor's, `sides` the board's rows
// in their order, [colour, team name]. Rewritten only when it says something else.
function paintSkirmish(box, type, s, sides) {
  const at = FIGHT_MAPS.indexOf(type) * 6;
  const own = s.counts.slice(at, at + 6);
  const hour = hourText(s.since);
  const key = JSON.stringify([type, own, hour, s.whole, s.late, sides]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.dataset.type = type;
  const name = MAP_TAB_NAME[type];
  box.textContent = '';
  box.setAttribute('aria-label', `${name} only, skirmish K/D since ${hour}${s.late ? ', kills before that not counted' : ''}`);
  const head = missedEl('div', 'wvw-own-head');
  const what = missedEl('span', 'wvw-own-what', 'Skirmish K/D');
  const since = missedEl('span', `wvw-own-since${s.late ? ' is-late' : ''}`, s.late ? ` ⚠ since ${hour}` : ` since ${hour}`);
  if (s.late) since.title = `Counted from ${hour}: kills from earlier in this skirmish are not in it.`;
  what.appendChild(since);
  head.append(missedEl('b', '', `${name} only`), what);
  const body = missedEl('div', 'wvw-own-cards');
  for (const [color, team] of sides) {
    const i = COLORS.indexOf(color);
    const [kills, deaths] = [withCommas(own[i]), withCommas(own[i + 3])];
    const kd = formatKd(own[i], own[i + 3]);
    const card = missedEl('div', `wvw-own-card own-${color}`);
    // Read as one thing, not as four loose ones.
    card.setAttribute('role', 'img');
    card.setAttribute('aria-label', `${team}: K/D ${kd}, ${kills} kills, ${deaths} deaths`);
    card.title = team;
    const counts = missedEl('span', 'wvw-own-counts');
    for (const [glyph, n] of [[GLYPH_SWORD, kills], [GLYPH_SKULL, deaths]]) {
      const pair = missedEl('span', '');
      pair.innerHTML = glyph;
      pair.appendChild(missedEl('span', '', n));
      counts.appendChild(pair);
    }
    card.append(missedEl('span', 'wvw-own-team', team), missedEl('b', '', kd), counts);
    body.appendChild(card);
  }
  // Over the cards, which keep their place unseen: the block is as tall empty as full.
  if (!own.some((n) => n)) {
    body.classList.add('is-none');
    body.appendChild(missedEl('p', '', s.whole ? `No kills on ${name} yet this skirmish.` : `No kills on ${name} since ${hour}.`));
  }
  box.append(head, body);
}

// ---- recent captures (the "Captures" tab) --------------------------------
// Camps to castles taken in the CAPTURES_WINDOW_MS up to the newest capture in the body, by last_flipped, not up to
// now: while the API repeats an old body the captures it knows stay listed instead of ageing out of a moving window.
const CAPTURES_WINDOW_MS = 30 * 60 * 1000;
const CAPTURES_MAX = 40;
const CAPTURE_TYPES = new Set(['Camp', 'Tower', 'Keep', 'Castle']);
// css/maps.css's breakpoint, where the column goes under the map.
const MAP_STACKED = '(max-width: 760px)';
const PANE_ROOM = 80;    // px left under the board, stacked
const PANE_MIN = 210;    // px, stacked
const PANE_FLOOR = 150;  // px, beside the map: under this the column outgrows the map

function recentCaptures(match) {
  // A clock running ahead on the API's side must not set the window.
  const ceiling = steadyNow() + 60000;
  let newest = 0;
  const maps = missedMaps(match).map(map => ({ map, stamp: openingStamp(map) }));
  for (const { map, stamp } of maps) {
    for (const o of missedObjectives(map)) {
      const at = Date.parse(o && o.last_flipped);
      if (Number.isFinite(at) && at <= ceiling && at !== stamp) newest = Math.max(newest, at);
    }
  }
  const out = [];
  for (const { map, stamp } of maps) {
    for (const o of missedObjectives(map)) {
      if (!o || typeof o.id !== 'string' || !CAPTURE_TYPES.has(o.type)) continue;
      const owner = missedOwner(o.owner);
      const at = Date.parse(o.last_flipped);
      if (owner === 'neutral' || !Number.isFinite(at) || at === stamp || at > newest || newest - at > CAPTURES_WINDOW_MS) continue;
      out.push({ at, id: o.id, type: o.type, owner, map: map.type });
    }
  }
  return out.sort((a, b) => (b.at - a.at) || a.id.localeCompare(b.id));
}

// The list, rebuilt only when what it shows moved. view: { box, match, goTo, spot, over }. A row lights its objective
// while pointed at; pressed, it opens the objective's map and lights it a moment, without selecting it: the list stays
// on screen.
function paintCaptures(view, items) { keepFocus(view.box, () => paintCapturesNow(view, items)); }
function paintCapturesNow(view, items) {
  const shown = items.slice(0, CAPTURES_MAX);
  const unlisted = items.length - shown.length;
  const key = JSON.stringify([shown, unlisted, view.over, new Date(steadyNow()).toDateString()]);
  if (view.box.dataset.key === key) return;
  view.box.dataset.key = key;
  view.box.textContent = '';
  if (!shown.length) {
    view.box.appendChild(missedEl('p', 'wvw-caps-none', view.over ? 'No captures yet this week.' : 'No recent captures.'));
    return;
  }
  for (const it of shown) {
    const map = MAP_TAB_NAME[it.map] || it.map;
    const row = missedEl('button', 'wvw-cap');
    row.type = 'button';
    row.dataset.obj = it.id;
    row.dataset.map = it.map;
    const when = missedHhmm(it.at) + missedDay(it.at, steadyNow());
    const time = missedEl('time', 'wvw-cap-time', when);
    time.dateTime = new Date(it.at).toISOString();
    row.appendChild(time);
    const src = markerIcon(it.type, it.owner);
    if (src) row.appendChild(missedImg(src, 20));
    row.appendChild(missedEl('span', 'wvw-cap-name', missedShortName(it.id)));
    row.appendChild(missedEl('span', 'wvw-cap-type', it.type));
    const chip = missedEl('span', 'wvw-cap-map', map);
    chip.dataset.full = map;
    chip.dataset.short = map.replace(/^(\w)\w* /, '$1');
    row.appendChild(chip);
    const id = matchTeamId(view.match, it.owner);
    const full = missedFullName(it.id);
    const kind = full.split(' ').pop() === it.type ? '' : `, ${it.type}`;
    const words = `${full}${kind} (${map}): taken by ${id ? getTeamName(id) : FOCUS_COLOR_WORD[it.owner]}`
      + ` at ${when}`;
    row.title = words;
    row.setAttribute('aria-label', words);
    row.addEventListener('click', (e) => { e.stopPropagation(); view.goTo(it.map, it.id, false); });
    const on = () => view.spot({ ids: [it.id] }, { map: it.map, el: row });
    const off = () => view.spot(null, { el: row });
    row.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') on(); });
    row.addEventListener('pointerleave', off);
    row.addEventListener('focus', on);
    row.addEventListener('blur', off);
    view.box.appendChild(row);
  }
  if (unlisted > 0) {
    view.box.appendChild(missedEl('p', 'wvw-caps-none wvw-caps-more',
      `${unlisted} older capture${unlisted === 1 ? '' : 's'} not listed.`));
  }
  watchCaptureFit(view.box);
}

// A row whose name is cut gives up, in this order and only while it is still cut: the chip's
// "Blue BL" for "BBL", the chip, the type word.
function captureNameCut(name) {
  if (name.scrollWidth > name.clientWidth) return true;
  const r = document.createRange();
  r.selectNodeContents(name);
  return r.getBoundingClientRect().width > name.getBoundingClientRect().width + 0.01;
}
// Every row takes a step before any is measured: a read after each write would lay the list out once a row.
// No step changes a row's height (the chip's margin keeps it under the text's) or the list's width, so the
// observer's own work never resizes the list: no loop.
function fitCapturesBox(box) {
  if (!box.clientWidth) return;
  let cut = [...box.querySelectorAll('.wvw-cap')];
  const chipSays = (row, form) => {
    const chip = row.querySelector('.wvw-cap-map');
    chip.textContent = chip.dataset[form];
  };
  for (const row of cut) {
    row.classList.remove('cap-short', 'cap-no-chip', 'cap-no-type');
    chipSays(row, 'full');
  }
  for (const step of ['cap-short', 'cap-no-chip', 'cap-no-type']) {
    cut = cut.filter((row) => captureNameCut(row.querySelector('.wvw-cap-name')));
    for (const row of cut) {
      row.classList.add(step);
      if (step === 'cap-short') chipSays(row, 'short');
    }
  }
}
const capturesWatched = new WeakSet();
function watchCaptureFit(box) {
  if (!capturesWatched.has(box) && window.ResizeObserver) {
    capturesWatched.add(box);
    new ResizeObserver(() => fitCapturesBox(box)).observe(box);
  }
  fitCapturesBox(box);
}

// ---- the popover -----------------------------------------------------
// Outline reads that resolved empty: the map's tab asks anew when picked, except the one the popover opens on,
// which has just waited on that read.
const emptyReads = new WeakSet();
function renderTierMapsContent(popover, match, regionName, tierNum, catalogue,
                               sectorsByType, pendingSectors, triggerEl, swap) {
  popover.textContent = '';

  popHeader(popover, `${regionName} Tier ${tierNum} · Live map`, []);

  const byType = new Map((match.maps || []).map((m) => [m.type, m]));
  // A tab exists because the tier has that map, not because its outline has arrived yet.
  const available = MAP_PANEL_ORDER.filter((t) => byType.has(t) && pendingSectors.has(t));
  if (!available.length) {
    const msg = hintLine('No objective data for this tier right now.');
    popover.appendChild(msg);
    return;
  }

  const tabs = document.createElement('div');
  tabs.className = 'wvw-tabs';
  popover.appendChild(tabs);

  const stage = document.createElement('div');
  stage.className = 'wvw-stage';
  popover.appendChild(stage);

  // The right-hand column, never over the map: "What happened" on top when there is one (paintMissed), then three
  // tabs over one pane: the scoreboard, the recent captures, and the objective a click picked.
  const side = document.createElement('div');
  side.className = 'wvw-side';

  const paneTabs = document.createElement('div');
  paneTabs.className = 'wvw-subtabs';
  paneTabs.setAttribute('role', 'group');
  paneTabs.setAttribute('aria-label', 'Map details');
  side.appendChild(paneTabs);

  const pane = document.createElement('div');
  pane.className = 'wvw-pane';
  side.appendChild(pane);

  const ownBox = document.createElement('div');
  ownBox.className = 'wvw-own';
  ownBox.hidden = true;
  ownBox.setAttribute('role', 'group');
  pane.appendChild(ownBox);

  const board = document.createElement('div');
  board.className = 'wvw-board';
  board.hidden = true;
  pane.appendChild(board);

  const caps = document.createElement('div');
  caps.className = 'wvw-caps';
  pane.appendChild(caps);

  const detail = document.createElement('div');
  detail.className = 'wvw-detail';
  pane.appendChild(detail);

  const paneTab = new Map();
  for (const [key, text, tip] of [
    ['board', 'Board', 'Objectives held and points per tick, every map added up'],
    ['captures', 'Captures', 'Camps, towers, keeps and castles taken in the 30 minutes up to the newest capture'],
    ['objective', 'Objective', 'The objective picked on the map'],
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wvw-subtab';
    b.dataset.pane = key;
    b.textContent = text;
    b.title = tip;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      // Not in paintPane: the one-second repaint and a map change run it too, and would fold the summary each time.
      if (key === 'captures') { missedFold(match.id); paintNote(); }
      showPane(key);
    });
    paneTabs.appendChild(b);
    paneTab.set(key, b);
  }

  // What the detail panel is showing, so the refresh can repaint it. Cleared with the panel: a point belongs to the
  // stage that drew it, and switching tabs throws that stage away.
  let selected = null;

  const PICK_SAID = ': details under Objective';
  const emptyDetail = () => {
    selected = null;
    // Only the pick's own words: a team's pick that moves the map has just said which one it shows.
    if (focusLive.textContent.endsWith(PICK_SAID)) focusLive.textContent = '';
    detail.textContent = '';
    delete detail.dataset.key;
    delete detail.dataset.showing;
    const p = document.createElement('p');
    p.className = 'wvw-detail-empty';
    // Both lists are named because the game names them apart and a defender treats them apart: the tier
    // arrives on its own, the lists under it are what the holding guild chose to install.
    p.textContent = 'Click an objective to see who holds it, how long they have had it, and its tactics and improvements.';
    detail.appendChild(p);
  };

  let current = null;
  let plotWrap = null;

  // ---- the focus (focusMatches): the board's pick, and a spotlight that stands in for it a moment (a chip or the
  // board pointed at). The pick outlives a tab change; a spotlight belongs to the map it was lit on.
  let focusPick = null;
  let focusSpot = null;     // { spec, el, bar }: el, when given, holds it; bar: the map's bar follows spec
  let focusTimer = 0;
  const focusCounts = (spec) => countFocusByMap(spec, available, liveMatch, byType, catalogue);
  const sumOf = (n) => [...n.values()].reduce((a, b) => a + b, 0);
  // Set by a click that sent the view to another map while more maps had some:
  // the board's note then says where the rest are (paintFocusNote).
  let focusAlso = false;
  const focusLive = document.createElement('span');
  focusLive.className = 'sr-only';
  focusLive.setAttribute('role', 'status');
  popover.appendChild(focusLive);
  const paintFocusNote = () => {
    const old = board.querySelector('.wvw-focus-note');
    const head = board.querySelector('.wvw-board-head');
    let parts = null;   // [text] or [type, count] pairs
    if (head && focusPick && !focusSpot) {
      parts = focusNoteParts(focusCounts(focusPick), focusAlso, current, available);
    }
    const key = JSON.stringify(parts);
    if (!parts) { if (old) old.remove(); return; }
    if (old && old.dataset.key === key) return;
    if (old) old.remove();
    const note = document.createElement('div');
    note.className = 'wvw-focus-note';
    note.dataset.key = key;
    if (typeof parts[0] === 'string') note.textContent = parts[0];
    else {
      note.append('also ');
      parts.forEach(([t, c], i) => {
        if (i) note.append(', ');
        note.append(`${c} on `);
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'wvw-focus-go';
        go.textContent = MAP_TAB_NAME[t] || t;
        go.title = `Show ${MAP_PANEL_NAME[t] || t}`;
        go.addEventListener('click', (e) => { e.stopPropagation(); show(t); });
        note.appendChild(go);
      });
    }
    head.after(note);
  };
  const paintFocus = () => {
    if (activeTrigger !== triggerEl) return;
    // A chip or board element rebuilt under the pointer never says it was left.
    if (focusSpot && focusSpot.el && !focusSpot.el.isConnected) focusSpot = null;
    if (plotWrap) {
      // A pick that nothing holds on any map darkens nothing.
      const empty = !focusSpot && !!focusPick && !sumOf(focusCounts(focusPick));
      plotWrap.paintFocus(empty ? null : focusSpot ? focusSpot.spec : focusPick);
      // The bar over the map follows the picked or previewed team (css/maps.css).
      const barTeam = focusBarTeam(focusPick, focusSpot);
      if (barTeam) plotWrap.dataset.focusTeam = barTeam;
      else delete plotWrap.dataset.focusTeam;
    }
    paintBoardFocus(board, focusPick, () => pickFocus(null));
    paintFocusNote();
  };
  // fromClick: the board was clicked. Only then does a pick with nothing on the map in view go to the map that has
  // the most (a tie: tab order), never on a refresh.
  const pickFocus = (spec, fromClick) => {
    clearTimeout(focusTimer);
    const was = focusPick;
    focusPick = spec;
    focusSpot = null;
    focusAlso = false;
    focusLive.textContent = '';
    let moveTo = null;
    if (spec && fromClick) {
      const n = focusCounts(spec);
      ({ moveTo, also: focusAlso } = focusMoveTarget(n, current, available));
      const words = focusWords(spec);
      if (moveTo) focusLive.textContent = `${words}: showing ${MAP_PANEL_NAME[moveTo] || moveTo}`;
      else if (!sumOf(n)) focusLive.textContent = `${words}: none on any map right now`;
    }
    if (moveTo) show(moveTo);
    keepBoardFocus(was, true, paintFocus);
  };
  // spotlight({ ids } or { color, type }, { map, el, ms }): lit only on that map's tab, for as long as el is pointed
  // at, or for ms (bar: the map's bar follows it too). A null spec puts the pick back: only el's own spotlight, when
  // el is given.
  const spotlight = (spec, opts = {}) => {
    if (!spec && opts.el && (!focusSpot || focusSpot.el !== opts.el)) return;
    if (spec && opts.map && opts.map !== current) return;
    clearTimeout(focusTimer);
    focusSpot = spec ? { spec, el: opts.el || null, bar: !!opts.bar } : null;
    if (spec && opts.ms) focusTimer = setTimeout(() => { focusSpot = null; paintFocus(); }, opts.ms);
    paintFocus();
  };
  // What the board picks (boardSpec). The same one again lets go.
  const pickFromBoard = (target) => {
    const el = target.closest('[data-focus-color], [data-focus-type]');
    if (!el || !board.contains(el)) return false;
    const spec = boardSpec(el);
    const same = !!focusPick && focusPick.color === spec.color && focusPick.type === spec.type;
    pickFocus(same ? null : spec, true);
    return true;
  };
  board.addEventListener('click', (e) => { if (pickFromBoard(e.target)) e.stopPropagation(); });
  board.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.target.getAttribute('role') !== 'button') return;
    e.preventDefault();
    pickFromBoard(e.target);
  });
  // A mouse over the board previews its pick on the map (the spotlight), the pick itself untouched.
  const hoverMouse = window.matchMedia('(hover:hover)');
  let previewEl = null;
  let preview = { key: '', skip: '' };
  const endPreview = () => {
    if (previewEl) spotlight(null, { el: previewEl });
    previewEl = null;
  };
  board.addEventListener('pointermove', (e) => {
    if (!hoverMouse.matches || e.pointerType !== 'mouse') return;
    const t = e.target.closest('[data-focus-color], [data-focus-type]');
    const el = t && board.contains(t) ? t : null;
    const held = !!previewEl && !!focusSpot && focusSpot.el === previewEl;
    const step = boardPreviewStep({ key: held ? preview.key : '', skip: preview.skip }, el ? boardSpecKey(boardSpec(el)) : '');
    preview = { key: step.key, skip: step.skip };
    if (step.act === 'end') endPreview();
    else if (step.act === 'show') {
      previewEl = el;
      spotlight(boardSpec(el), { el, bar: true });
    }
  });
  board.addEventListener('pointerleave', () => { preview = { key: '', skip: '' }; endPreview(); });
  board.addEventListener('click', (e) => {
    const t = e.target.closest('[data-focus-color], [data-focus-type]');
    if (!t || !board.contains(t)) return;
    previewEl = null;
    preview = { key: '', skip: boardSpecKey(boardSpec(t)) };
  }, true);
  // A tap on the popover's empty space lets go - not one on a control or in a pane
  // (the list below), and not the end of a drag across the map.
  let downAt = null;
  popover.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; }, true);
  popover.addEventListener('click', (e) => {
    if (!focusPick || e.target.closest('.wvw-board, .wvw-marker, .wvw-zoom, .wvw-hud, .wvw-hud-note, .wvw-missed, .wvw-tabs, .wvw-subtabs, .wvw-caps, .wvw-detail')) return;
    if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    pickFocus(null);
  });
  mapFocusEscape = () => {
    if (activeTrigger !== triggerEl || !focusPick) return false;
    pickFocus(null);
    return true;
  };
  // paintMapBoard rebuilds the board and a cleared pick takes its pill away; a focus held there is put back.
  const boardSpot = (el) => {
    if (el.classList.contains('wvw-focus-go')) return `go|${el.textContent}`;
    return `${(el.closest('[data-focus-color]') || el).dataset.focusColor || ''}|${el.dataset.focusType || ''}`
      + `|${el.classList.contains('wvw-board-team')}`;
  };
  // The boardSpot of what makes this pick.
  const pickSpot = (p) => `${p.color || ''}|${p.type || ''}|${!p.type}`;
  // keyOnly: a focus left by a click is let go. What was held being gone (the pill, a map the note no longer names),
  // it goes to what made the pick.
  const keepBoardFocus = (pick, keyOnly, rebuild) => {
    const el = board.contains(document.activeElement) ? document.activeElement : null;
    const had = el && (!keyOnly || el.matches(':focus-visible')) ? boardSpot(el) : null;
    rebuild();
    if (!had) return;
    const all = [...board.querySelectorAll('[role="button"], .wvw-focus-pill, .wvw-focus-go')];
    const back = all.find((b) => boardSpot(b) === had) || (pick && all.find((b) => boardSpot(b) === pickSpot(pick)));
    if (back) back.focus({ preventScroll: true });
  };
  // This map's skirmish over the board. It takes or gives back its room only when `settled`, the board being drawn for
  // a tab just picked: later the board is under someone's finger, so data that comes waits and data that goes leaves
  // the room empty.
  const paintOwn = (settled) => {
    const s = board.hidden ? null : latestSkirmishFor(newestBodyOf(liveMatch));
    if (settled) ownBox.hidden = !s;
    const on = !!s && !ownBox.hidden;
    ownBox.classList.toggle('is-gone', !on);
    if (on) {
      paintSkirmish(ownBox, current, s, [...board.querySelectorAll('.wvw-board-row[data-focus-color]')]
        .map((r) => [r.dataset.focusColor, r.querySelector('.wvw-board-team').textContent]));
    }
    board.classList.toggle('is-all', on);
    const label = board.querySelector('.wvw-board-head .wvw-board-team');
    if (label && !label.querySelector('.wvw-focus-pill') && label.textContent !== heldWords(board)) label.textContent = heldWords(board);
  };
  const paintBoard = (m, live, keyOnly) => keepBoardFocus(focusPick, keyOnly, () => {
    const held = previewEl && focusSpot && focusSpot.el === previewEl ? preview.key : '';
    paintMapBoard(board, m, live);
    paintOwn(keyOnly);
    // The rebuilt board holds a new element where the pointer rests: the preview moves onto it.
    const again = held && [...board.querySelectorAll('[data-focus-color], [data-focus-type]')].find((e) => boardSpecKey(boardSpec(e)) === held);
    if (again) { previewEl = again; spotlight(boardSpec(again), { el: again, bar: true }); } else paintFocus();
  });

  // The corners' state, and killView's answer that picked the hot tab (null before the first).
  let corners = null;
  let hotView = null;
  let hotType = null; // the tab markHotTab chose, null when none is hot
  let litTypes = []; // the tabs wearing swords: hotType and every map past the same floor
  // Until this popover's own first read ends, the score time is the standings' read (up to five minutes old) and
  // could flash amber: an age that is not stale yet shows at once, a stale one waits for the read.
  let firstReadDone = false;
  const paintCorners = () => {
    if (!corners) return;
    const rose = matchScoreRoseAt(match.id);
    const known = firstReadDone || (rose > 0 && scoreFresh(rose, HUD_STALE_MS));
    corners.paint(hotView, current, known ? rose : 0, latestFightsFor(newestBodyOf(liveMatch)));
    // Orange swords on every map with a fight, striking on the busiest; elsewhere they are neutral.
    const l = plotWrap && plotWrap.querySelector('.wvw-hud-l');
    if (!l) return;
    l.classList.toggle('is-cold', !litTypes.includes(current));
    paintStrike(l);
  };
  const paintStrike = (l) => strikeCorner(l, hotType !== null && current === hotType && litTypes.length > 1, hotType && tabByType.get(hotType));

  // A pick made from a list (the summary's chips, the captures) leaves the
  // summary as it is: only a click on the map itself folds it.
  let listPick = false;
  const draw = (type, sectors) => {
    focusSpot = null;
    // Not the body this popover opened with: a tab change would put the board back to the opening's numbers.
    paintBoard(liveMatch, matchIsLive(liveMatch), true);
    // Emptying the stage takes the column out of the document, and its focus with it.
    const held = side.contains(document.activeElement) ? document.activeElement : null;
    stage.textContent = '';
    plotWrap = sectors && sectors.length
      ? buildMapStage(liveMatch, byType.get(type), sectors, catalogue, (p, m) => {
        selected = p;
        renderObjectiveDetail(detail, p, m);
        detail.scrollTop = 0;
        if (!listPick) { missedFold(match.id); paintNote(); }
        showPane('objective');
        const said = `${p.meta.name || p.ob.id}${PICK_SAID}`;
        if (focusLive.textContent !== said) focusLive.textContent = said;
      })
      : null;
    if (plotWrap) {
      // Over the plot, not inside the SVG: everything in there pans and zooms with the terrain.
      const sb = buildScoreBar(byType.get(type), matchIsLive(liveMatch));
      if (sb) plotWrap.appendChild(sb);
      corners = buildMapCorners(plotWrap, match.id);
      paintCorners();
      stage.appendChild(plotWrap);
      paintStrike(plotWrap.querySelector('.wvw-hud-l'));
    } else {
      // Without the outline (the frame) or a single marker there is no map; the other tabs are unaffected,
      // which is why this replaces the stage and not the popover.
      const msg = document.createElement('p');
      msg.className = 'hint wvw-stage-msg';
      msg.textContent = "Couldn't load this map right now.";
      stage.appendChild(msg);
    }
    stage.appendChild(side);
    if (held) held.focus({ preventScroll: true });
    emptyDetail();
    paintNote();
    paintFocus();
  };

  const show = (type, atOpen = false) => {
    // The active tab asks again only when its read came back empty; a drawn tab and a read still in the air stay as they are.
    if (current === type && !emptyReads.has(pendingSectors.get(type))) return;
    current = type;
    for (const b of tabs.children) {
      const on = b.dataset.type === type;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    }
    const ready = sectorsByType.get(type);
    if (ready) { draw(type, ready); return; }
    // Not here yet: only the tab that opens is waited on, so clicking another early can land ahead of its outline.
    stage.textContent = '';
    const wait = document.createElement('p');
    wait.className = 'hint wvw-stage-msg';
    wait.innerHTML = '<span class="spinner"></span>Loading this map\u2026';
    stage.appendChild(wait);
    let read = pendingSectors.get(type);
    if (!atOpen && emptyReads.has(read)) {
      read = getSectors(byType.get(type).id).catch(() => []);
      pendingSectors.set(type, read);
    }
    const asked = read;
    asked.then((arr) => {
      // Before the guard: a tab left before the answer lands is owed a new read too.
      if (!arr.length) emptyReads.add(asked);
      // The popover can be closed and another tab picked while this is in the air.
      if (activeTrigger !== triggerEl || current !== type) return;
      if (arr.length) sectorsByType.set(type, arr);
      draw(type, arr);
    });
  };

  const tabByType = new Map();

  // What happened while the data was away: paintMissed, for this match. A
  // chip opens its map's tab and selects the objective, as a click on it would.
  missedOpen = { matchId: match.id, trigger: triggerEl };
  const goTo = (type, id, select = true) => {
    show(type);
    if (id == null) return;
    const pick = () => {
      if (activeTrigger !== triggerEl || current !== type || !plotWrap) return;
      if (select) { listPick = true; plotWrap.selectObjective(id); listPick = false; }
      spotlight({ ids: [id] }, { ms: FOCUS_TAP_MS });
    };
    if (sectorsByType.get(type)) pick(); else pendingSectors.get(type).then(pick);
  };
  const paintNote = () => {
    paintMissed({ matchId: match.id, side, type: current, goTo, spot: spotlight, repaint: paintNote });
    paintPane();
    if (plotWrap) plotWrap.ringChanged();
    if (focusSpot && focusSpot.el && !focusSpot.el.isConnected) paintFocus();
  };

  // ---- the pane under the tabs: one box shown, hugging what it holds up to the pane's height, then scrolling.
  // Beside the map it ends where the map ends; stacked under it (a phone) it has a fixed height, so the map above
  // does not move when the tab changes. The map is measured once per width, map and window height: measuring on
  // every repaint feeds back, the pane stretching the column, the map with it, then the pane again. The drawing
  // is measured, not its frame, which is the one the column stretches.
  let paneOn = 'board';
  let paneSize = null;   // { key, at }: the map's bottom (wide) or the pane (stacked)
  const sizePane = () => {
    let h;
    if (window.matchMedia(MAP_STACKED).matches) {
      const key = `stacked ${window.innerWidth} ${ownBox.hidden}`;
      if (!paneSize || paneSize.key !== key || paneSize.guess) {
        // From the board's own height, while it shows; a guess until it does.
        const rows = paneOn === 'board' && !board.hidden ? board.offsetHeight : 0;
        const own = rows && !ownBox.hidden ? board.offsetTop - ownBox.offsetTop : 0;
        paneSize = { key, at: Math.max(own + rows + PANE_ROOM, PANE_MIN), guess: !rows };
      }
      h = paneSize.at;
    } else {
      const plot = plotWrap && plotWrap.querySelector('.wvw-plot');
      if (!plot) return;
      const top = side.getBoundingClientRect().top;
      // The window's height caps the drawing's. No part of the key depends on the pane.
      const key = `wide ${Math.round(plot.getBoundingClientRect().width)} ${window.innerHeight} ${current}`;
      if (!paneSize || paneSize.key !== key) {
        // The frame's bottom border under the drawing.
        paneSize = { key, at: plot.getBoundingClientRect().bottom - top + 1 };
      }
      // Under the tabs, which move when "What happened" comes or goes.
      const gap = parseFloat(getComputedStyle(side).rowGap) || 0;
      h = Math.max(PANE_FLOOR, Math.floor(paneSize.at - (paneTabs.getBoundingClientRect().bottom - top) - gap));
    }
    if (side.style.getPropertyValue('--pane-h') !== `${h}px`) side.style.setProperty('--pane-h', `${h}px`);
  };
  // The backdrop is as big as the window and leaves with the popover: a resize is measured at once, with no listener to remove.
  if (window.ResizeObserver) new ResizeObserver(() => sizePane()).observe(activeBackdrop);
  const paintPane = () => {
    // Nothing picked (a map tab change throws the pick away): back to the board.
    if (paneOn === 'objective' && !selected) paneOn = 'board';
    // A finished week lists nothing: the game has not published the next one, and the old lines would read as now.
    const over = !matchIsLive(liveMatch);
    const items = over ? [] : recentCaptures(liveMatch);
    for (const [key, b] of paneTab) {
      const on = key === paneOn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    paneTab.get('objective').disabled = !selected;
    const label = `Captures (${items.length})`;
    if (paneTab.get('captures').textContent !== label) paneTab.get('captures').textContent = label;
    board.classList.toggle('is-off', paneOn !== 'board');
    ownBox.classList.toggle('is-off', paneOn !== 'board');
    caps.classList.toggle('is-off', paneOn !== 'captures');
    detail.classList.toggle('is-off', paneOn !== 'objective');
    paintCaptures({ box: caps, match: liveMatch, goTo, spot: spotlight, over }, items);
    sizePane();
  };
  const showPane = (key) => {
    if (key === 'objective' && !selected) return;
    if (key === 'board' && paneOn !== key) paintOwn(true);
    paneOn = key;
    paintPane();
  };

  let hotMarked = false;
  const markHotTab = (src) => {
    const { hot, rates, view } = hotMapOf(newestBodyOf(src), available);
    hotMarked = true;
    hotView = view;
    hotType = hot;
    litTypes = view.lit;
    paintMapBadges(match.id);

    // Every second: what is already there stays, or the strike would start over.
    for (const [type, b] of tabByType) {
      const had = b.querySelector('.wvw-tab-swords');
      const clash = b.querySelector('.wvw-clash');
      if (litTypes.includes(type)) {
        if (!had) {
          const im = document.createElement('img');
          im.className = 'wvw-tab-swords';
          im.src = 'assets/icons/Event_Swords.webp';
          im.alt = '';
          im.width = 14;
          im.height = 14;
          b.insertBefore(im, b.firstChild);
          // The label shifts over: pinned to the corner, the swords would land on top of it.
          b.classList.add('is-lit');
        }
        const c = fightCount(rates, type);
        b.title = `${MAP_PANEL_NAME[type] || type} — ${c.kills} kills in ${c.mins} min`
          + (type === hot ? ', more than any other map' : '');
      } else {
        if (had) { had.remove(); b.classList.remove('is-lit'); }
        b.title = MAP_PANEL_NAME[type] || type;
      }
      b.classList.toggle('is-hot', type === hot);
      // The strike singles out the busiest of several; a lone fight keeps the plain swords.
      const strikes = type === hot && litTypes.length > 1;
      b.classList.toggle('is-striking', strikes);
      if (strikes && !clash) b.insertBefore(strikeSwords(), b.firstChild);
      else if (!strikes && clash) clash.remove();
    }
    // After the tabs: the corner's strike starts in step with the tab's.
    paintCorners();
  };

  // The freshest answer this popover has seen, not the one it opened with. Everything that reads "how the match
  // stands right now" has to read this, or it quietly undoes the opening pull.
  let liveMatch = match;
  let hotFresh = false;

  // The open tab from liveMatch. Live or not is asked at every paint, never kept from the opening: a tier can turn over
  // while the maps are open.
  let paintedLive = matchIsLive(match);
  const paintLive = () => {
    const now = byType.get(current);
    const live = matchIsLive(liveMatch);
    paintedLive = live;
    paintBoard(liveMatch, live);
    if (plotWrap && plotWrap.applyLive && now) plotWrap.applyLive(now, live, liveMatch);
    // The panel was born from a click and then stood still: the marker beside it can change hands, tier or
    // guild meanwhile. applyLive rewrites the point in place, so repainting is all it takes.
    if (selected) renderObjectiveDetail(detail, selected, liveMatch);
    if (plotWrap) {
      const old = plotWrap.querySelector('.wvw-scorebar');
      const sb = buildScoreBar(now, live);
      if (old) old.remove();
      if (sb) plotWrap.appendChild(sb);
    }
    paintCorners();
    paintNote();
  };

  // One fetch of this tier's match and the repaint when it lands, on opening and then on the poll. Stamped when
  // asked, not when answered, so a catch-up and the poll do not both fire for the same gap. The sequence number
  // keeps a slow answer from painting over a newer one that overtook it, unless the older answer is a body of the
  // copy further along (the copy is asked once per gap, so a newer read may not have it).
  let pulledAt = 0;
  let pullSeq = 0;
  let paintedSeq = 0;
  let replaced = false;
  const pullFresh = async () => {
    if (replaced) return;
    pulledAt = Date.now();
    const asked = Date.now();
    const seq = ++pullSeq;
    let fresh;
    try {
      // Never behind what this page has already seen: see fetchMatches.
      fresh = await fetchMatches(`${API_BASE}/wvw/matches?id=${encodeURIComponent(match.id)}`);
    } catch {
      // A body further along, come while the game's read failed (our copy, late: offerLate), is painted all the same.
      const kept = newestMatches.get(match.id);
      if (kept && matchIsBehind(liveMatch, kept.match)) fresh = kept.match;
      else if (returnRetryTake()) {
        setTimeout(() => { if (activePopover === popover && document.visibilityState !== 'hidden') pullFresh(); }, RETURN_RETRY_MS);
      }
    }
    // Not on the opening's own first read: the opening has just asked, with its retries.
    const refresh = firstReadDone;
    firstReadDone = true;
    // A catalogue that failed at the opening is asked for again here; the shields are drawn when it lands.
    if (refresh && !upgradeCatalogue) {
      getUpgradeCatalogue().then((lines) => {
        const now = byType.get(current);
        if (lines.size && !replaced && activePopover === popover && plotWrap && plotWrap.applyLive && now) {
          plotWrap.applyLive(now, matchIsLive(liveMatch), liveMatch);
        }
      });
    }
    if (replaced || activeTrigger !== triggerEl || !fresh || !Array.isArray(fresh.maps)) return;
    if (!readMayPaint(seq, paintedSeq, fresh, liveMatch)) return;
    paintedSeq = Math.max(paintedSeq, seq);
    // A week can bring other maps under the same tabs: the outlines, the pictures and every stage were
    // built for the old ids, so the opening is done again on this body, on the tab that was open.
    // Only while this popover is the one open: one closed and reopened by the same button keeps the trigger,
    // and its late answer would stop the poll of the one on screen.
    if (activePopover === popover && fresh.maps.some((m) => byType.has(m.type) && byType.get(m.type).id !== m.id)) {
      replaced = true;
      clearInterval(mapPollTimer);
      mapCatchUp = null;
      mapAhead = null;
      fillTierMaps(popover, fresh, regionName, tierNum, triggerEl,
        { type: current, focus: popover.contains(document.activeElement) });
      return;
    }
    for (const m of fresh.maps) if (byType.has(m.type)) byType.set(m.type, m);
    liveMatch = fresh;
    hotFresh = true;
    recordFightSamples([fresh], asked);
    markHotTab(liveMatch);
    paintLive();
    // A rise after a gap is dated by the history, unread here since the gap began: once, then killSheetAt passes gapFrom.
    const gapFrom = (newestMatches.get(match.id) || {}).gapFrom;
    if (gapFrom && killSheetAt < gapFrom) {
      getKillSheet().then(() => { if (activeTrigger === triggerEl) { paintCorners(); paintNote(); } });
    } else if (hotView && hotView.counting && Date.now() - killSheetAskedAt >= KILLS_ASK_AGAIN_MS) {
      // Counting from this page's own readings: the history was out or short at the opening, and the
      // opening's read is all it gets otherwise until a gap or a reopen past the cache.
      getKillSheet(KILLS_ASK_AGAIN_MS).then(() => { if (activeTrigger === triggerEl) { markHotTab(liveMatch); paintNote(); } });
    }
  };

  // A standings refresh may rebuild the board, taking this popover's button with it, so none runs while one is open
  // (refreshStandings). This asks for one match, not all nine, and repaints in place.
  // Visible is enough, focus is not asked for: the window beside the game is where these maps are read.
  // Only a hidden tab skips the tick, and mapCatchUp pulls the moment it is shown again.
  clearInterval(mapPollTimer);
  mapPollTimer = setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    // A catch-up just ran; this tick would ask again seconds later.
    if (Date.now() - pulledAt < MAP_REFRESH_MS / 2) return;
    pullFresh();
  }, MAP_REFRESH_MS);
  mapCatchUp = () => {
    if (Date.now() - pulledAt >= MAP_REFRESH_MS) pullFresh();
  };
  mapAhead = (ids) => {
    if (document.visibilityState !== 'hidden' && ids.has(match.id)) pullFresh();
  };

  clearInterval(mapTickTimer);
  mapTickTimer = setInterval(() => {
    tickRi(stage);
    if (matchIsLive(liveMatch) !== paintedLive) paintLive();   // the week ended under the open map
    // The kills' silence grows by the second as the score's age does: swords, badge and corner are judged together.
    if (hotMarked) markHotTab(liveMatch); else paintCorners();
    paintOwn();   // the last skirmish's count goes by the clock, with the game not answering too
    paintNote();
  }, 1000);

  for (const type of available) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wvw-tab';
    b.dataset.type = type;
    const label = document.createElement('span');
    label.textContent = MAP_TAB_NAME[type] || type;
    b.appendChild(label);
    b.title = MAP_PANEL_NAME[type] || type;
    b.addEventListener('click', (e) => { e.stopPropagation(); show(type); });
    tabs.appendChild(b);
    tabByType.set(type, b);
  }
  // The swords wait for the fresh reading: the one this popover opened with can be minutes old and pick another map,
  // and they would jump a breath later. Unless the body this page keeps rose within HOT_NOW_MS: then they go up at
  // once. A read that never lands leaves the stale one, after 2.5 s.
  const keptNow = newestMatches.get(match.id);
  if (keptNow && scoreFresh(keptNow.at, HOT_NOW_MS)) {
    liveMatch = keptNow.match;
    markHotTab(liveMatch);
  }
  setTimeout(() => {
    if (activeTrigger === triggerEl && !hotFresh) markHotTab(liveMatch);
  }, 2500);
  // Again when the sheet lands, but only with a fresh reading to apply it to: it resolves from cache on every later
  // open, and would fire straight back over the fresh answer.
  getKillSheet().then(() => {
    if (activeTrigger !== triggerEl) return;
    if (hotFresh) markHotTab(liveMatch);
    else paintCorners(); // the history may have backdated the score time
  });
  const opening = swap && available.includes(swap.type) ? swap.type : available[0];
  show(opening, true);
  if (swap && swap.focus) tabByType.get(opening).focus();
  if (typeof highlightsMapOpened === 'function') highlightsMapOpened(match.id, goTo); // a highlight's map tab

  // Now, rather than at the first poll: the body in hand can be five minutes old.
  pullFresh();

  // The other lite terrain pictures, decoded once the first map is up, so a tab switch starts no download of its own.
  // One at a time, so they do not race what the visible map is still pulling.
  const warmTerrain = () => {
    const queue = available.filter((t) => t !== current);
    const next = () => {
      if (activeTrigger !== triggerEl) return;   // closed while waiting
      const type = queue.shift();
      if (!type) return;
      const pic = MAP_IMAGE[(byType.get(type) || {}).id];
      if (!pic) { next(); return; }
      const im = new Image();
      im.src = pic.lite;
      // A failed warm-up is not an error: the tab that needs the picture asks again.
      if (im.decode) im.decode().then(next, next);
      else { im.onload = next; im.onerror = next; }
    };
    next();
  };
  // Not for a connection that has asked to be spared: nobody asked to see these yet.
  const conn = navigator.connection;
  if (!conn || !(conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) {
    if (window.requestIdleCallback) requestIdleCallback(warmTerrain, { timeout: 4000 });
    else setTimeout(warmTerrain, 1500);
  }
}

// The rest of a tier's opening, once maps-early.js has opened the popover with its spinner and this file has loaded.
// `swap`: the same popover opened again on a body with other map ids, { type, focus } of the tab that was open.
async function fillTierMaps(popover, match, regionName, tierNum, triggerEl, swap = null) {
  // The button's body is as old as the standings panel's last read.
  match = newestBodyOf(match);

  const wanted = (match.maps || []).filter((m) => MAP_PANEL_ORDER.includes(m.type));
  const firstType = swap && wanted.some((m) => m.type === swap.type)
    ? swap.type
    : MAP_PANEL_ORDER.find((t) => wanted.some((m) => m.type === t));
  const firstMap = wanted.find((m) => m.type === firstType);

  // The terrain picture, asked for here rather than by the <image> node, which is built after everything
  // below has resolved and would queue behind the API. Same URL, so the <image> finds it in the cache.
  const firstPic = firstMap && MAP_IMAGE[firstMap.id];
  if (firstPic) { const pre = new Image(); pre.src = firstPic.lite; }

  // Started, never awaited: none of these draws a map. They land while the map is already on screen.
  getUpgradeCatalogue();
  getEmblemPieces();
  // Started here and never awaited: the first tab must not wait on a spreadsheet.
  getKillSheet();
  const tacticIds = [];
  for (const m of match.maps || []) {
    for (const ob of m.objectives || []) {
      if (Array.isArray(ob.guild_upgrades)) tacticIds.push(...ob.guild_upgrades);
    }
  }
  if (tacticIds.length) getTacticCatalogue(tacticIds);

  // All four outlines go out at once, but only the tab that opens is waited on, so an opening is not
  // charged the slowest of them. show() waits on one if you get there first.
  const sectorsByType = new Map();
  const pendingSectors = new Map();
  for (const m of wanted) {
    const p = getSectors(m.id).catch(() => []);
    pendingSectors.set(m.type, p);
    p.then((arr) => { if (arr.length) sectorsByType.set(m.type, arr); else emptyReads.add(p); });
  }

  let catalogue;
  try {
    const [cat] = await Promise.all([
      getObjectiveCatalogue(),
      firstType ? pendingSectors.get(firstType) : null,
    ]);
    catalogue = cat;
  } catch {
    if (activePopover !== popover) return;
    popover.textContent = '';
    const msg = hintLine("Couldn't load the map data right now.");
    popover.appendChild(msg);
    return;
  }

  // Closed and opened again, the same button holds a new popover.
  if (activePopover !== popover) return;
  renderTierMapsContent(popover, match, regionName, tierNum, catalogue,
    sectorsByType, pendingSectors, triggerEl, swap);
}
