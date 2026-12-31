`effects-runtime` follows [Semantic Versioning 2.0.0](http://semver.org/).

#### Release Schedule
- **Weekly release**: patch version at the end of every week for routine bugfix (anytime for urgent bugfix).
- **Monthly release**: minor version at the end of every month for new features.
- Major version release is not included in this schedule for breaking change and new features.

---

## 2.11.3

`2025-12-31`

- Fix(effects-core): re-tessellate ShapeComponent when screen scale grows. [#1667](https://github.com/galacean/effects-runtime/pull/1667) @ChengYi996

## 2.11.2

`2026-12-23`

- Test: fix geometry material stub and canvas focus trigger in unit tests. [#1644](https://github.com/galacean/effects-runtime/pull/1644) @wumaolinmaoan
- Fix(multimedia): fallback to default video url when HEVC fails to load. [#1646](https://github.com/galacean/effects-runtime/pull/1646) @ChengYi996
- Test: fix geometry material stub and canvas focus trigger in unit tests. [#1644](https://github.com/galacean/effects-runtime/pull/1644) @wumaolinmaoan
- Fix: prevent inactive compositions from updating, rendering, and handling input. [#1647](https://github.com/galacean/effects-runtime/pull/1647) @wumaolinmaoan
- Perf: reduce per-frame control rendering overhead. [#1651](https://github.com/galacean/effects-runtime/pull/1651) @wumaolinmaoan
- Fix(editor-gizmo): add 2D edit controls and correct mask previews. [#1650](https://github.com/galacean/effects-runtime/pull/1650) @Fzc09
- Fix: respect item activation and preserve Control.enabled. [#1653](https://github.com/galacean/effects-runtime/pull/1653) @wumaolinmaoan
- Test(editor-gizmo): verify Escape cancels transform previews. [#1655](https://github.com/galacean/effects-runtime/pull/1655) @Fzc09
- Fix: prevent sprite sheet flicker on page transitions and loops. [#1656](https://github.com/galacean/effects-runtime/pull/1656) @wumaolinmaoan

## 2.11.1

`2026-12-17`

- Fix: correct UV sampling, skinning variants, and solid colors. [#1635](https://github.com/galacean/effects-runtime/pull/1635) @wumaolinmaoan
- Fix: keep Spine and Effect components paused after gotoAndStop. [#1638](https://github.com/galacean/effects-runtime/pull/1638) @Fzc09
- Fix(editor-gizmo): add render modes for the 3D viewport. [#1639](https://github.com/galacean/effects-runtime/pull/1639) @Fzc09
- Fix(editor-gizmo): share viewport configuration and improve item creation and transforms. [#1640](https://github.com/galacean/effects-runtime/pull/1640) @Fzc09
- Test: fix geometry material stub and canvas focus trigger in unit tests. [#1644](https://github.com/galacean/effects-runtime/pull/1644) @wumaolinmaoan

## 2.11.0

`2026-12-04`

### Feat
- Feat: add EngineServer and GUIServer, with a unified engine server architecture. [#1546](https://github.com/galacean/effects-runtime/pull/1546) @wumaolinmaoan
  - Refactor: move timeline playback control into `CompositionComponent`. [#1542](https://github.com/galacean/effects-runtime/pull/1542) @wumaolinmaoan
  - Refactor: improve effects object registration and lifecycle management. [#1540](https://github.com/galacean/effects-runtime/pull/1540) @wumaolinmaoan
  - Refactor: update the render pipeline and engine server architecture. [#1548](https://github.com/galacean/effects-runtime/pull/1548) @wumaolinmaoan
  - Refactor: unify GPU resource abstractions across rendering backends. [#1549](https://github.com/galacean/effects-runtime/pull/1549) @wumaolinmaoan
  - Refactor: replace serialization decorators with explicit `toData` and `fromData`. [#1534](https://github.com/galacean/effects-runtime/pull/1534) @wumaolinmaoan
- Feat: implement fixed update and late fixed update stages in engine and components. [#1556](https://github.com/galacean/effects-runtime/pull/1556) @wumaolinmaoan
- Feat: support dynamic timeline track bindings. [#1571](https://github.com/galacean/effects-runtime/pull/1571) @wumaolinmaoan
  - Refactor: migrate transform animations to absolute keyframes. [#1567](https://github.com/galacean/effects-runtime/pull/1567) @wumaolinmaoan
  - Refactor: drive particle emitter transforms through `TransformTrack`. [#1541](https://github.com/galacean/effects-runtime/pull/1541) @wumaolinmaoan
  - Refactor: reuse curve instances in property playable assets. [#1566](https://github.com/galacean/effects-runtime/pull/1566) @wumaolinmaoan
  - Refactor: merge `PlayableAsset` into `TimelineClip`. [#1575](https://github.com/galacean/effects-runtime/pull/1575) @wumaolinmaoan
  - Refactor: replace `SpritePropertyTrack` with `ObjectReferencePropertyTrack`. [#1576](https://github.com/galacean/effects-runtime/pull/1576) @wumaolinmaoan
  - Refactor: remove runtime playable wrappers and simplify timeline evaluation. [#1568](https://github.com/galacean/effects-runtime/pull/1568) @wumaolinmaoan
  - Refactor: separate runtime instance IDs from serialized IDs. [#1600](https://github.com/galacean/effects-runtime/pull/1600) @wumaolinmaoan
  - Refactor: decouple item behaviors from item type. [#1552](https://github.com/galacean/effects-runtime/pull/1552) @wumaolinmaoan
- Feat: add 2D editor gizmo plugin. [#1553](https://github.com/galacean/effects-runtime/pull/1553) @wumaolinmaoan
  - Feat: add gizmo focus change events and update effects item naming. [#1561](https://github.com/galacean/effects-runtime/pull/1561) @wumaolinmaoan
  - Feat: add 2D vector shape and pen path editing. [#1599](https://github.com/galacean/effects-runtime/pull/1599) @Fzc09
  - Feat: add persistent rulers and guide snapping. [#1591](https://github.com/galacean/effects-runtime/pull/1591) @Fzc09
  - Feat: add configurable editing tools and host integration. [#1613](https://github.com/galacean/effects-runtime/pull/1613) @Fzc09
  - Feat: persist edits and complete vertex keyframes. [#1615](https://github.com/galacean/effects-runtime/pull/1615) @Fzc09
  - Feat: add rich text editing. [#1603](https://github.com/galacean/effects-runtime/pull/1603) @Fzc09
  - Feat: notify edit mode changes and unify gizmo types. [#1625](https://github.com/galacean/effects-runtime/pull/1625) @Fzc09
  - Fix: use bounding boxes for 2D gizmo effects hit testing. [#1587](https://github.com/galacean/effects-runtime/pull/1587) @wumaolinmaoan
  - Fix: preserve drag sessions across mouse button changes. [#1596](https://github.com/galacean/effects-runtime/pull/1596) @wumaolinmaoan
  - Fix: prevent dropped mouse releases during multi-button input. [#1584](https://github.com/galacean/effects-runtime/pull/1584) @wumaolinmaoan
  - Perf: optimize gizmo selection and transform interactions. [#1598](https://github.com/galacean/effects-runtime/pull/1598) @wumaolinmaoan
- Feat: add frame fills, strokes and styled title rendering. [#1585](https://github.com/galacean/effects-runtime/pull/1585) @wumaolinmaoan
  - Feat: add variable-width strokes. [#1589](https://github.com/galacean/effects-runtime/pull/1589) @wumaolinmaoan
  - Feat(rich-text): support underlines for strategy rich text. [#1618](https://github.com/galacean/effects-runtime/pull/1618) @Fryt1
  - Fix: limit font scaling. [#1573](https://github.com/galacean/effects-runtime/pull/1573) @wumaolinmaoan
- Feat: add layer-owned path masks and explicit track matte support. [#1602](https://github.com/galacean/effects-runtime/pull/1602) @ChengYi996
  - Fix: handle missing composition components after render-level fallback. [#1555](https://github.com/galacean/effects-runtime/pull/1555) @wumaolinmaoan
  - Fix: preserve global render order when updating subcompositions. [#1564](https://github.com/galacean/effects-runtime/pull/1564) @wumaolinmaoan
- Feat: add RGBD environment textures and a skybox render pass. [#1623](https://github.com/galacean/effects-runtime/pull/1623) @wumaolinmaoan
  - Refactor: decouple skybox background rendering from IBL. [#1620](https://github.com/galacean/effects-runtime/pull/1620) @wumaolinmaoan
  - Refactor: separate camera scheduling and move GUI into a pass. [#1617](https://github.com/galacean/effects-runtime/pull/1617) @wumaolinmaoan
- Feat: add element tagging and tag management. [#1550](https://github.com/galacean/effects-runtime/pull/1550) @wumaolinmaoan
  - Revert: remove the VFX item tagging system. [#1551](https://github.com/galacean/effects-runtime/pull/1551) @wumaolinmaoan
- Feat(multimedia): add video replacement and optimize texture uploads. [#1597](https://github.com/galacean/effects-runtime/pull/1597) @ChengYi996
  - Fix: prevent video autoplay during text editing. [#1577](https://github.com/galacean/effects-runtime/pull/1577) @wumaolinmaoan
- Feat: add selection outlines to the 3D gizmo. [#1616](https://github.com/galacean/effects-runtime/pull/1616) @wumaolinmaoan

### Refactor
- Refactor: decouple scene preparation from engine state. [#1605](https://github.com/galacean/effects-runtime/pull/1605) @wumaolinmaoan
  - Refactor: remove redundant scene storage. [#1607](https://github.com/galacean/effects-runtime/pull/1607) @wumaolinmaoan
- Refactor: integrate the runtime 2D/3D editor gizmo. [#1614](https://github.com/galacean/effects-runtime/pull/1614) @wumaolinmaoan
- Refactor: replace `GPUVertexLayout` with `VertexBuffer`. [#1594](https://github.com/galacean/effects-runtime/pull/1594) @wumaolinmaoan
  - Refactor(spine): upload active vertices through geometry. [#1595](https://github.com/galacean/effects-runtime/pull/1595) @chenmo0204
- Refactor: unify renderer bounds and decouple mesh picking. [#1609](https://github.com/galacean/effects-runtime/pull/1609) @wumaolinmaoan
- Refactor: render component markers with core visualization components. [#1626](https://github.com/galacean/effects-runtime/pull/1626) @wumaolinmaoan

### Perf
- Perf: reuse graphics buffers and streamline draw submission. [#1580](https://github.com/galacean/effects-runtime/pull/1580) @wumaolinmaoan
- Perf(spine): reduce per-frame mesh buffer uploads. [#1588](https://github.com/galacean/effects-runtime/pull/1588) @chenmo0204

### Fix
- Fix: reject JSON requiring a newer runtime version. [#1624](https://github.com/galacean/effects-runtime/pull/1624) @wumaolinmaoan
- Fix: default texture filtering to `LINEAR`. [#1608](https://github.com/galacean/effects-runtime/pull/1608) @wumaolinmaoan
- Fix: fix the `toColor` parameter. [#1604](https://github.com/galacean/effects-runtime/pull/1604) @Fzc09
- Fix: use the closed-form solver from `bezier-easing` 3.2 in `BezierEasing`. [#1554](https://github.com/galacean/effects-runtime/pull/1554) @gre
- Fix: remove final scene version assertions from mask tests. [#1563](https://github.com/galacean/effects-runtime/pull/1563) @ChengYi996
- Fix: avoid redundant framebuffer resolves and scene-color copies. [#1631](https://github.com/galacean/effects-runtime/pull/1631) @wumaolinmaoan

### Chore
- Chore: integrate 2D gizmos into dev tools and redesign the Scene and Sequencer panels. [#1578](https://github.com/galacean/effects-runtime/pull/1578) @wumaolinmaoan
  - Chore: reorganize the dev tools file structure. [#1579](https://github.com/galacean/effects-runtime/pull/1579) @wumaolinmaoan
- Chore: upgrade the toolchain to Node 24 and pnpm 10. [#1581](https://github.com/galacean/effects-runtime/pull/1581) @yiiqii
- Chore: replace local release scripts with `@galacean/release-tools`. [#1582](https://github.com/galacean/effects-runtime/pull/1582) @yiiqii
- Chore(deps): add `only-allow` as an explicit dev dependency. [#1583](https://github.com/galacean/effects-runtime/pull/1583) @yiiqii
- Chore: bump `@galacean/effects-specification` to 2.10.1. [#1610](https://github.com/galacean/effects-runtime/pull/1610) @wumaolinmaoan

## 2.10.7

`2026-12-04`

- Fix(core): avoid quadratic backtracking in colorToArr rgba regex. [#1619](https://github.com/galacean/effects-runtime/pull/1619) @ofri-peretz

## 2.10.6

`2026-11-09`

- Fix(multimedia): preserve settings until the first video binding. [#1590](https://github.com/galacean/effects-runtime/pull/1590) @ChengYi996

## 2.10.5

`2026-11-06`

- Fix: preserve video playback rate during automatic updates. [#1570](https://github.com/galacean/effects-runtime/pull/1570) @ChengYi996

## 2.10.4

`2026-10-12`

- Fix: migrate legacy mask references through scene 3.7. [#1559](https://github.com/galacean/effects-runtime/pull/1559) @ChengYi996

## 2.10.3

`2026-09-15`

- Fix: unbind VAO after WebGL draw calls. [#1543](https://github.com/galacean/effects-runtime/pull/1543) @wumaolinmaoan

## 2.10.2

`2026-09-07`

- Fix: guard optional canvas DOM APIs. [#1538](https://github.com/galacean/effects-runtime/pull/1538) @wumaolinmaoan

## 2.10.1

`2026-09-03`

- Fix: preserve context for externally owned canvas. [#1535](https://github.com/galacean/effects-runtime/pull/1535) @wumaolinmaoan

## 2.10.0

`2026-08-31`

### Feat
- Feat: add `CanvasItem`, `CanvasLayer` component and `RectTransform`. [#1457](https://github.com/galacean/effects-runtime/pull/1457) @wumaolinmaoan
  - Feat: add `Control` input event system. [#1514](https://github.com/galacean/effects-runtime/pull/1514) @wumaolinmaoan
  - Refactor: unify control input events and acceptance handling. [#1516](https://github.com/galacean/effects-runtime/pull/1516) @wumaolinmaoan
  - Refactor: unify GUI coordinates to top-left origin. [#1517](https://github.com/galacean/effects-runtime/pull/1517) @wumaolinmaoan
  - Fix: preserve drag state until mouseup. [#1518](https://github.com/galacean/effects-runtime/pull/1518) @wumaolinmaoan
  - Feat: add `Control` and `Container` automatic layout system. [#1519](https://github.com/galacean/effects-runtime/pull/1519) @wumaolinmaoan
  - Feat: add basic controls, scrolling, and scissor support. [#1520](https://github.com/galacean/effects-runtime/pull/1520) @wumaolinmaoan
  - Feat: add theme overrides and improve styling consistency. [#1522](https://github.com/galacean/effects-runtime/pull/1522) @wumaolinmaoan
  - Feat: add text input, popup, menu, and color picker controls. [#1524](https://github.com/galacean/effects-runtime/pull/1524) @wumaolinmaoan
- Feat: add shape trim path. [#1468](https://github.com/galacean/effects-runtime/pull/1468) @wumaolinmaoan
- Feat: support multiple masks. [#1482](https://github.com/galacean/effects-runtime/pull/1482) @ChengYi996
  - Fix: restore mask material state. [#1503](https://github.com/galacean/effects-runtime/pull/1503) @ChengYi996
- Feat: support additive transform clip mixing. [#1497](https://github.com/galacean/effects-runtime/pull/1497) @ChengYi996
- Feat: add `Sprite` asset and support timeline sprite key frame animation. [#1489](https://github.com/galacean/effects-runtime/pull/1489) @wumaolinmaoan
- Feat: default to preferred `KTX2` and `HEVC` assets. [#1487](https://github.com/galacean/effects-runtime/pull/1487) @ChengYi996
- Feat: implement context lost and restore handling in GL engine. [#1502](https://github.com/galacean/effects-runtime/pull/1502) @wumaolinmaoan
- Feat: add engine create/destroy callbacks to plugin system. [#1504](https://github.com/galacean/effects-runtime/pull/1504) @wumaolinmaoan
  - Refactor: derive `Composition` event system from engine instead of props. [#1505](https://github.com/galacean/effects-runtime/pull/1505) @wumaolinmaoan

### Refactor
- Refactor: move geometry buffers to core and centralize WebGL buffer and `VAO` handling. [#1508](https://github.com/galacean/effects-runtime/pull/1508) @wumaolinmaoan
  - Refactor: move geometry draw logic to renderer. [#1512](https://github.com/galacean/effects-runtime/pull/1512) @wumaolinmaoan
- Refactor: migrate `.claude` config to `.agents` structure. [#1531](https://github.com/galacean/effects-runtime/pull/1531) @yiiqii

### Perf
- Perf: opt canvas pool `getCanvasAndContext` performance. [#1471](https://github.com/galacean/effects-runtime/pull/1471) @wumaolinmaoan

### Fix
- Fix: GL engine `bindTexture` issue. [#1469](https://github.com/galacean/effects-runtime/pull/1469) @wumaolinmaoan
  - Fix: only resize textures when oversize to avoid NPOT regression. [#1480](https://github.com/galacean/effects-runtime/pull/1480) @wumaolinmaoan
- Fix: text glyph atlas top cropped by wrong font metrics. [#1499](https://github.com/galacean/effects-runtime/pull/1499) @wumaolinmaoan
  - Fix: ensure minimum canvas size for text rendering. [#1509](https://github.com/galacean/effects-runtime/pull/1509) @wumaolinmaoan
- Fix: restrict `FrameComponent` hit test to its border band. [#1506](https://github.com/galacean/effects-runtime/pull/1506) @wumaolinmaoan
- Fix: instantiate precomposition use item end behavior. [#1507](https://github.com/galacean/effects-runtime/pull/1507) @wumaolinmaoan
- Fix: keep `composition` order stable without mutating array. [#1513](https://github.com/galacean/effects-runtime/pull/1513) @wumaolinmaoan

### Chore
- Chore: replace full-project lint hook with changed-files-only eslint. [#1478](https://github.com/galacean/effects-runtime/pull/1478) @wumaolinmaoan
- Chore: remove unnecessary `console.error` logs in `bezier-curve.ts`. [#1498](https://github.com/galacean/effects-runtime/pull/1498) @wumaolinmaoan
- Chore: locate suite by title so frame-diff screenshots show when running a single case. [#1479](https://github.com/galacean/effects-runtime/pull/1479) @wumaolinmaoan
- Chore: update particle and text item unit test. [#1510](https://github.com/galacean/effects-runtime/pull/1510) @wumaolinmaoan
  - Chore: remove unused `sleep` utility from GL framebuffer tests. [#1528](https://github.com/galacean/effects-runtime/pull/1528) @wumaolinmaoan
- Chore: bump `@galacean/effects-math` to `1.2.0`. [#1488](https://github.com/galacean/effects-runtime/pull/1488) @wumaolinmaoan
  - Chore: bump `@galacean/effects-math` to `1.2.1`. [#1527](https://github.com/galacean/effects-runtime/pull/1527) @wumaolinmaoan
- Chore: bump `@galacean/effects-specification` to `2.9.0`. [#1526](https://github.com/galacean/effects-runtime/pull/1526) @wumaolinmaoan

### Test
- Test: improve unit test execution efficiency. [#1530](https://github.com/galacean/effects-runtime/pull/1530) @wumaolinmaoan

## 2.9.4

`2026-08-28`

- Fix: replace Set spread operator with Array.from to avoid SWC compilation issues. [#1496](https://github.com/galacean/effects-runtime/pull/1496) @chenmo0204

## 2.9.3

`2026-06-29`

- Fix: wrong line break for CJK text with space. [#1492](https://github.com/galacean/effects-runtime/pull/1492) @wumaolinmaoan

## 2.9.2

`2026-06-26`

- Fix(dom-content): decode HTML entities before fetch. [#1481](https://github.com/galacean/effects-runtime/pull/1481) @chenmo0204
  - Extract decodeHtmlEntities() and call it before fetchAsBase64 so that entity-encoded URLs like '?a=1&b=2' are decoded to '?a=1&b=2', preventing CDN 404 caused by literal '&' in the request.
  - Wrap base64 value in quotes when the original attribute had no quotes; without quotes the HTML parser truncates at the first ';' inside the base64 string, breaking the image source.
  - Add FETCH_FAIL_HINT to fetch error logs for easier debugging.
  - Add unit tests for HTML entity decoding and unquoted attribute quoting.
- Fix: particle system component access in gizmo component. [#1483](https://github.com/galacean/effects-runtime/pull/1483) @wumaolinmaoan

## 2.9.1

`2026-05-29`

- Fix: text item animation scale issue. [#1472](https://github.com/galacean/effects-runtime/pull/1472) @wumaolinmaoan
- Fix: prevent delayed videos from playing before activation. [#1466](https://github.com/galacean/effects-runtime/pull/1466) @ChengYi996

## 2.9.0

`2026-05-11`

### Feat
- Feat: add `getTextWidth` function. [#1336](https://github.com/galacean/effects-runtime/pull/1336) @Fryt1
  - Feat: text component support auto width. [#1390](https://github.com/galacean/effects-runtime/pull/1390) @wumaolinmaoan
- Feat: support Arabic text elements. [#1432](https://github.com/galacean/effects-runtime/pull/1432) @chenzhaozheng
- Feat: add animation event. [#1349](https://github.com/galacean/effects-runtime/pull/1349) @wumaolinmaoan
  - Refactor: rename `AnimationEventReference.event` to `data`. [#1452](https://github.com/galacean/effects-runtime/pull/1452) @wumaolinmaoan
- Feat: add a method to toggle transparent video rendering. [#1374](https://github.com/galacean/effects-runtime/pull/1374) @ChengYi996
  - Refactor: video-component playback control. [#1429](https://github.com/galacean/effects-runtime/pull/1429) @ChengYi996
  - Fix: video play logic and resource cleanup on destroy. [#1404](https://github.com/galacean/effects-runtime/pull/1404) @ChengYi996
- Feat: add frame component for clip content and draw background. [#1398](https://github.com/galacean/effects-runtime/pull/1398) @wumaolinmaoan
  - Feat: item outside the frame clip should not be clickable. [#1419](https://github.com/galacean/effects-runtime/pull/1419) @wumaolinmaoan
  - Fix: draw geometry mask pre store stencil states. [#1412](https://github.com/galacean/effects-runtime/pull/1412) @wumaolinmaoan
  - Fix: mask mode unit test. [#1411](https://github.com/galacean/effects-runtime/pull/1411) @wumaolinmaoan
- Feat: add `Graphics` for 2d rendering. [#1364](https://github.com/galacean/effects-runtime/pull/1364) @wumaolinmaoan
  - Feat: add `BoundingBox` for storing and manipulating the boundary information of objects. [#1410](https://github.com/galacean/effects-runtime/pull/1410) @wumaolinmaoan
  - Feat: add adaptive build density support for shape component. [#1426](https://github.com/galacean/effects-runtime/pull/1426) @wumaolinmaoan
  - Fix: shape gradient interpolation issue. [#1440](https://github.com/galacean/effects-runtime/pull/1440) @wumaolinmaoan
- Feat: add precomposition loading function. [#1416](https://github.com/galacean/effects-runtime/pull/1416) @wumaolinmaoan
- Feat: remove useless bezier error message and export bezier utils. [#1435](https://github.com/galacean/effects-runtime/pull/1435) @liyincheng
- Feat: add DOM-content plugin. [#1447](https://github.com/galacean/effects-runtime/pull/1447) @chenmo0204
  - Fix(test): parse JSON string in dom-content spec. [#1459](https://github.com/galacean/effects-runtime/pull/1459) @yiiqii

### Refactor
- Refactor: `composition` component set children render order using `track` order. [#1338](https://github.com/galacean/effects-runtime/pull/1338) @wumaolinmaoan
- Refactor: particle track time synchronization logic. [#1381](https://github.com/galacean/effects-runtime/pull/1381) @wumaolinmaoan
  - Refactor: particle system renderer create in particle system `onStart`. [#1425](https://github.com/galacean/effects-runtime/pull/1425) @wumaolinmaoan
- Refactor: text item calculates its own transform size. [#1377](https://github.com/galacean/effects-runtime/pull/1377) @wumaolinmaoan
  - Refactor: extract common text component logic and improve documentation. [#1415](https://github.com/galacean/effects-runtime/pull/1415) @yiiqii
  - Refactor: remove the dependency on `fontscale` in text layout calculations. [#1431](https://github.com/galacean/effects-runtime/pull/1431) @wumaolinmaoan
  - Refactor: improve RTL text rendering and line-breaking logic. [#1439](https://github.com/galacean/effects-runtime/pull/1439) @ChengYi996
  - Fix: text font family unit test. [#1366](https://github.com/galacean/effects-runtime/pull/1366) @wumaolinmaoan
  - Fix: rich text wrap enabled logic. [#1376](https://github.com/galacean/effects-runtime/pull/1376) @wumaolinmaoan
  - Fix: text item shadow rendering and rich text display overflow. [#1399](https://github.com/galacean/effects-runtime/pull/1399) @wumaolinmaoan
  - Fix: rich text visible and display overflow mode text clipping issue. [#1405](https://github.com/galacean/effects-runtime/pull/1405) @wumaolinmaoan
  - Fix: text component auto height is invalid. [#1421](https://github.com/galacean/effects-runtime/pull/1421) @wumaolinmaoan
  - Fix: text outline width issue. [#1460](https://github.com/galacean/effects-runtime/pull/1460) @wumaolinmaoan
- Refactor: unify vfx item and precomposition manager instantiate logic. [#1418](https://github.com/galacean/effects-runtime/pull/1418) @wumaolinmaoan
- Refactor: overhaul `ktx2` plugin with robustness fixes and perf improvements. [#1434](https://github.com/galacean/effects-runtime/pull/1434) @ChengYi996
  - Fix: register `KTX2 loader` before loading compressed texture in test. [#1456](https://github.com/galacean/effects-runtime/pull/1456) @ChengYi996
- Refactor: merge `GLRenderer` and `GLMaterial` into `effects-core`. [#1437](https://github.com/galacean/effects-runtime/pull/1437) @wumaolinmaoan
- Refactor: update type definitions for component data interfaces. [#1436](https://github.com/galacean/effects-runtime/pull/1436) @wumaolinmaoan

### Perf
- Perf: use `gl.finish` instead of `sleep` to improve frame test performance. [#1420](https://github.com/galacean/effects-runtime/pull/1420) @wumaolinmaoan

### Fix
- Fix: use `window.devicePixelRatio` to calculate default pixel ratio. [#1382](https://github.com/galacean/effects-runtime/pull/1382) @wumaolinmaoan
  - Fix: remove auto fps downgrade for Android/HarmonyOS and unify default behavior. [#1423](https://github.com/galacean/effects-runtime/pull/1423) @chenmo0204
- Fix: performance issues caused by forward time intervals. [#1449](https://github.com/galacean/effects-runtime/pull/1449) @wumaolinmaoan
- Fix: editor gizmo null frame buffer setting issue. [#1454](https://github.com/galacean/effects-runtime/pull/1454) @wumaolinmaoan
- Fix: item transform animation did not continue playing when the end behavior is forward. [#1458](https://github.com/galacean/effects-runtime/pull/1458) @wumaolinmaoan

### Chore
- Chore: add Claude Code configuration files. [#1417](https://github.com/galacean/effects-runtime/pull/1417) @yiiqii
  - Chore: remove unused function. [#1383](https://github.com/galacean/effects-runtime/pull/1383) @yiiqii
- Chore: upgrade `effects-specification` to `2.8.0 stable` and add engine constraints. [#1455](https://github.com/galacean/effects-runtime/pull/1455) @yiiqii
  - Chore: bump `imgui` to `1.92`. [#1446](https://github.com/galacean/effects-runtime/pull/1446) @wumaolinmaoan

### Test
- Refactor(test): restructure case tests into profile-driven framework architecture. [#1462](https://github.com/galacean/effects-runtime/pull/1462) @yiiqii
  - Feat(test): add diff heatmap visualization and `viewer.js` zoom for case tests. [#1461](https://github.com/galacean/effects-runtime/pull/1461) @yiiqii

## 2.8.12

`2026-04-28`

- Fix: webgl 1 compatibility issues with shape shaders. [#1448](https://github.com/galacean/effects-runtime/pull/1448) @wumaolinmaoan

## 2.8.11

`2026-04-17`

- Fix: shape gradient interpolation issue. [#1440](https://github.com/galacean/effects-runtime/pull/1440) @wumaolinmaoan

## 2.8.10

`2026-03-20`

- Chore: add type hints for /alipay, /wechat, /douyin and other module imports in some packages. [#1427](https://github.com/galacean/effects-runtime/pull/1427) @zheeeng
- Fix: rich text overflow setting invalid. [#1413](https://github.com/galacean/effects-runtime/pull/1413) @wumaolinmaoan

## 2.8.9

`2026-02-27`

- Fix: text item shadow rendering and rich text display overflow. [#1399](https://github.com/galacean/effects-runtime/pull/1399) @wumaolinmaoan
- Fix: rich text auto resize calculation logic. [#1400](https://github.com/galacean/effects-runtime/pull/1400) @wumaolinmaoan
- Fix: adjust letter spacing and line height calculations. [#1403](https://github.com/galacean/effects-runtime/pull/1403) @wumaolinmaoan
- Fix: item hit test recursive logic. [#1406](https://github.com/galacean/effects-runtime/pull/1406) @wumaolinmaoan
- Fix: rich text visible and display over flow mode text clipping issue. [#1405](https://github.com/galacean/effects-runtime/pull/1405) @wumaolinmaoan
- Fix: video play logic and resource cleanup on destroy. [#1404](https://github.com/galacean/effects-runtime/pull/1404) @ChengYi996

## 2.8.8

`2026-02-04`

- Fix: correct letter spacing calculation in text component. [#1392](https://github.com/galacean/effects-runtime/pull/1392) @wumaolinmaoan
- Fix: text component shadow color setting. [#1391](https://github.com/galacean/effects-runtime/pull/1391) @wumaolinmaoan
- Fix: improve floating-point precision handling in bernstein function. [#1388](https://github.com/galacean/effects-runtime/pull/1388) @ChengYi996
- Fix: rich text wrap width calculation issue. [#1394](https://github.com/galacean/effects-runtime/pull/1394) @wumaolinmaoan

## 2.8.7

`2026-01-30`

- Fix: rich text wrap enabled logic. [#1376](https://github.com/galacean/effects-runtime/pull/1376) @wumaolinmaoan
- Fix: use window.devicePixelRatio to calculate default pixel ratio. [#1382](https://github.com/galacean/effects-runtime/pull/1382) @wumaolinmaoan

## 2.8.6

`2026-01-15`

- Fix: error caused by the dispose of the ticker array during iteration. [#1379](https://github.com/galacean/effects-runtime/pull/1379) @wumaolinmaoan
- Fix: destroy engine if player creation fails. [#1378](https://github.com/galacean/effects-runtime/pull/1378) @wumaolinmaoan

## 2.8.5

`2026-01-15`

- Fix: particle should emit click event when interact behavior is remove. [#1371](https://github.com/galacean/effects-runtime/pull/1371) @wumaolinmaoan
- Fix: use `Array.from` to split emoji string char. [#1369](https://github.com/galacean/effects-runtime/pull/1369) @wumaolinmaoan

## 2.8.4

`2026-01-09`

- Chore: opt valid font family check logic in desktop. [#1360](https://github.com/galacean/effects-runtime/pull/1360) @wumaolinmaoan
  - Fix: text font family unit test. [#1366](https://github.com/galacean/effects-runtime/pull/1366) @wumaolinmaoan
- Fix: text outline should not draw when outline width is 0. [#1361](https://github.com/galacean/effects-runtime/pull/1361) @wumaolinmaoan
- Fix: unify the rendering size units for rich text and sprite. [#1363](https://github.com/galacean/effects-runtime/pull/1363) @wumaolinmaoan

## 2.8.3

`2026-01-05`

- Fix: create with data support mipmap. [#1347](https://github.com/galacean/effects-runtime/pull/1347) @Fryt1
- Fix: don't render outline when outlineWidth is undefined. [#1351](https://github.com/galacean/effects-runtime/pull/1351) @Fryt1
- Fix: geometry indices deserialize issue. [#1350](https://github.com/galacean/effects-runtime/pull/1350) @wumaolinmaoan
- Fix: outline layout. [#1352](https://github.com/galacean/effects-runtime/pull/1352) [#1356](https://github.com/galacean/effects-runtime/pull/1356) @Fryt1
- Fix: adapt ffd shader to fit max vertex uniform vectors. [#1355](https://github.com/galacean/effects-runtime/pull/1355) @ChengYi996

## 2.8.2

`2025-12-25`

- Fix: update textVariable assignment logic. [#1329](https://github.com/galacean/effects-runtime/pull/1329) @Fryt1
- Fix: unify line height configuration on business side. [#1339](https://github.com/galacean/effects-runtime/pull/1339) @Fryt1
- Fix: improve video loading compatibility. [#1342](https://github.com/galacean/effects-runtime/pull/1342) @ChengYi996
- Fix: lost old gl context when player dispose. [#1340](https://github.com/galacean/effects-runtime/pull/1340) @wumaolinmaoan
- Fix: pre composition and dynamic added item hit test process. [#1337](https://github.com/galacean/effects-runtime/pull/1337) @wumaolinmaoan

## 2.8.1

`2025-12-23`

- Chore: catch render errors during material use. [#1333](https://github.com/galacean/effects-runtime/pull/1333) @wumaolinmaoan

## 2.8.0

`2025-12-18`

### Feat
- Feat: add pointer up down and move event. [#1243](https://github.com/galacean/effects-runtime/pull/1243) @wumaolinmaoan
  - Fix: hit test id null issue. [#1283](https://github.com/galacean/effects-runtime/pull/1283) @wumaolinmaoan
- Feat: support for parsing etc1s and uastc ktx2 textures. [#1263](https://github.com/galacean/effects-runtime/pull/1263) @ChengYi996
  - Feat: add unit test for ktx2 loading time and memory usage. [#1293](https://github.com/galacean/effects-runtime/pull/1293) @ChengYi996
  - Fix: compressed texture unit test. [#1290](https://github.com/galacean/effects-runtime/pull/1290) @ChengYi996
  - Fix: remove ktx2 unreasonable test. [#1295](https://github.com/galacean/effects-runtime/pull/1295) @ChengYi996
  - Chore: prevent duplicate texture loader registration. [#1321](https://github.com/galacean/effects-runtime/pull/1321) @ChengYi996
- Feat: refactor rich text and layout, add some api. [#1285](https://github.com/galacean/effects-runtime/pull/1285) @Fryt1
  - Feat: add `setWorldPosition` interface. [#1271](https://github.com/galacean/effects-runtime/pull/1271) @wumaolinmaoan
  - Feat: add `PositionConstraint` component. [#1272](https://github.com/galacean/effects-runtime/pull/1272) @wumaolinmaoan
  - Feat: add `setLineHeight` function. [#1276](https://github.com/galacean/effects-runtime/pull/1276) @Fryt1
  - Feat: add get default props. [#1281](https://github.com/galacean/effects-runtime/pull/1281) @Fryt1
  - Feat: add setOutlineEnabled method. [#1325](https://github.com/galacean/effects-runtime/pull/1325) @Fryt1
  - Fix: text compatibility and expose comments. [#1292](https://github.com/galacean/effects-runtime/pull/1292) @Fryt1
  - Fix: rich text layout alignment and overflow handling. [#1317](https://github.com/galacean/effects-runtime/pull/1317) @Fryt1
- Feat: add render target pool. [#1294](https://github.com/galacean/effects-runtime/pull/1294) @wumaolinmaoan
- Feat: add render target blit func. [#1298](https://github.com/galacean/effects-runtime/pull/1298) @wumaolinmaoan
  - refactor post process pass using blit function
- Feat: effects component support mask settings. [#1300](https://github.com/galacean/effects-runtime/pull/1300) @wumaolinmaoan
- Feat: change method access public. [#1301](https://github.com/galacean/effects-runtime/pull/1301) @Fryt1
- Feat: unify color range 0 - 1. [#1305](https://github.com/galacean/effects-runtime/pull/1305) @Fryt1
- Feat: add `setTextWidth`. [#1307](https://github.com/galacean/effects-runtime/pull/1307) @Fryt1
- Feat: add `setTextHeight` method. [#1312](https://github.com/galacean/effects-runtime/pull/1312) @Fryt1
- Feat: add hevc video detection and play function. [#1311](https://github.com/galacean/effects-runtime/pull/1311) @ChengYi996
- Feat: add item `getDescendants` func. [#1315](https://github.com/galacean/effects-runtime/pull/1315) @wumaolinmaoan

### Refactor
- Refactor: player engine creation logic. [#1248](https://github.com/galacean/effects-runtime/pull/1248) @wumaolinmaoan
- Refactor: remove unused plugin lifetime func. [#1278](https://github.com/galacean/effects-runtime/pull/1278) @wumaolinmaoan
- Refactor: plugin creation logic. [#1280](https://github.com/galacean/effects-runtime/pull/1280) @wumaolinmaoan
  - Fix: supply new plugin info. [#1296](https://github.com/galacean/effects-runtime/pull/1296) @yiiqii
- Refactor: clean up render pass code. [#1288](https://github.com/galacean/effects-runtime/pull/1288) @wumaolinmaoan
- Refactor: render pass options initialization and execute logic. [#1291](https://github.com/galacean/effects-runtime/pull/1291) @wumaolinmaoan
- Refactor: opt plugin system lifetime func name and notes. [#1303](https://github.com/galacean/effects-runtime/pull/1303) @wumaolinmaoan

### Perf
- Perf: opt linear curve calculation performance. [#1270](https://github.com/galacean/effects-runtime/pull/1270) @wumaolinmaoan

### Fix
- Fix: composition `onItemMessage` build type issue. [#1269](https://github.com/galacean/effects-runtime/pull/1269) @wumaolinmaoan
- Fix: `maskableGraphic` property default value initialization logic. [#1277](https://github.com/galacean/effects-runtime/pull/1277) @wumaolinmaoan
- Fix: compositions were not removed from the engine in editor mode. [#1297](https://github.com/galacean/effects-runtime/pull/1297) @wumaolinmaoan
- Fix: item render order invalid. [#1304](https://github.com/galacean/effects-runtime/pull/1304) @wumaolinmaoan
- Fix: gizmo plugin image load cause initialization error. [#1313](https://github.com/galacean/effects-runtime/pull/1313) @wumaolinmaoan
- Fix: prevent video from auto-playing when it finishes loading. [#1316](https://github.com/galacean/effects-runtime/pull/1316) @ChengYi996
- Fix: video element autoplay false. [#1326](https://github.com/galacean/effects-runtime/pull/1326) @wumaolinmaoan
- Fix: system frame buffer view port setting. [#1318](https://github.com/galacean/effects-runtime/pull/1318) @wumaolinmaoan

### Chore
- Chore: sprite loop use textureSheetAnimation property. [#1302](https://github.com/galacean/effects-runtime/pull/1302) @wumaolinmaoan

## 2.7.5

`2025-12-18`

- Fix: revert particle update logic. [#1322](https://github.com/galacean/effects-runtime/pull/1322) @wumaolinmaoan

## 2.7.4

`2025-11-25`

- Fix: particles did not replay during the composition replay. [#1286](https://github.com/galacean/effects-runtime/pull/1286) @wumaolinmaoan

## 2.7.3

`2025-11-14`

- Fix: richText `document` object adapter inject. [#1274](https://github.com/galacean/effects-runtime/pull/1274) @yiiqii

## 2.7.2

`2025-11-10`

- Chore: no `setCurrentTime` when playing in video. [#1261](https://github.com/galacean/effects-runtime/pull/1261) @ChengYi996

## 2.7.1

`2025-11-04`

- Fix: add `version34Migration` and move rich-text handling to `version35Migration`. [#1258](https://github.com/galacean/effects-runtime/pull/1258) @Fryt1

## 2.7.0

`2025-10-28`

### Feat
- Feat: add shape gradient color. [#1111](https://github.com/galacean/effects-runtime/pull/1111) @wumaolinmaoan
  - Feat: shape component support multi strokes and fills. [#1115](https://github.com/galacean/effects-runtime/pull/1115) @wumaolinmaoan
  - Feat: shape add texture paint mode. [#1174](https://github.com/galacean/effects-runtime/pull/1174) @wumaolinmaoan
  - Refactor: color stop use Color class type. [#1120](https://github.com/galacean/effects-runtime/pull/1120) @wumaolinmaoan
  - Refactor: move old shape logic to migration. [#1142](https://github.com/galacean/effects-runtime/pull/1142) @wumaolinmaoan
  - Refactor: move stroke setting to shape data. [#1201](https://github.com/galacean/effects-runtime/pull/1201) @wumaolinmaoan
  - Refactor: shape stroke attributes. [#1203](https://github.com/galacean/effects-runtime/pull/1203) @wumaolinmaoan
  - Fix: mask shape color mask setting. [#1236](https://github.com/galacean/effects-runtime/pull/1236) @wumaolinmaoan
- Feat: shape component support multi strokes and fills rendering. [#1220](https://github.com/galacean/effects-runtime/pull/1220) @wumaolinmaoan
- Feat: shape component support fill and stroke property animation. [#1121](https://github.com/galacean/effects-runtime/pull/1121) @wumaolinmaoan
- Feat: add shape texture transform. [#1204](https://github.com/galacean/effects-runtime/pull/1204) @wumaolinmaoan
- Feat: implement variable control points FFD grid animation and allow applying multiple templates. [#1118](https://github.com/galacean/effects-runtime/pull/1118) @ChengYi996
  - Implemented FFD (Free-Form Deformation) grid animation
  - Supports variable rows and columns for control points
  - Enabled template preset configurations
  - Allows multiple templates to be stacked for combined effects
- Feat: support ffd keyframe. [#1195](https://github.com/galacean/effects-runtime/pull/1195) @ChengYi996
  - Fix: ffd keyframe problem. [#1198](https://github.com/galacean/effects-runtime/pull/1198) @ChengYi996
- Feat: stop update control points num and bbx in real time. [#1196](https://github.com/galacean/effects-runtime/pull/1196) @ChengYi996
- Feat: animation graph add `getStateMachineNode` interface. [#1124](https://github.com/galacean/effects-runtime/pull/1124) @wumaolinmaoan
- Feat: sprite component support loop configuration. [#1228](https://github.com/galacean/effects-runtime/pull/1228) @wumaolinmaoan
- Feat: text line letter spacing. [#1129](https://github.com/galacean/effects-runtime/pull/1129) @Fryt1
  - Fix: outline `fontOffset` bug. [#1144](https://github.com/galacean/effects-runtime/pull/1144) @Fryt1
  - Fix: align letter spacing logic with current overflow mode. [#1146](https://github.com/galacean/effects-runtime/pull/1146) @Fryt1
  - Fix: rich text plugin alignment mode and `lineGap` algorithm. [#1207](https://github.com/galacean/effects-runtime/pull/1207) @Fryt1
  - Fix: Resolve compilation errors caused by comments. [#1213](https://github.com/galacean/effects-runtime/pull/1213) @Fryt1
  - Fix: Address the issue of font shifting due to uninitialized canvas character description when calculating line count. [#1237](https://github.com/galacean/effects-runtime/pull/1237) @Fryt1
  - Fix: `getLineCount` ensure width calculation is correct. [#1247](https://github.com/galacean/effects-runtime/pull/1247) @Fryt1
- Feat: rich text parser support escape. [#1141](https://github.com/galacean/effects-runtime/pull/1141) @zheeeng
- Feat: implement `loadFontFamily`. [#1143](https://github.com/galacean/effects-runtime/pull/1143) @Fryt1
- Feat: implement aduio component pause goto setTime func 2.7. [#1171](https://github.com/galacean/effects-runtime/pull/1171) @ChengYi996
- Feat: add `Vector3Property` track and playable. [#1193](https://github.com/galacean/effects-runtime/pull/1193) @wumaolinmaoan
- Feat: add world to screen space position conversion interface. [#1230](https://github.com/galacean/effects-runtime/pull/1230) @wumaolinmaoan
- Feat: add trust xhr status 0. [#1123](https://github.com/galacean/effects-runtime/pull/1123) @yiiqii

### Refactor
- Refactor: material textures dispose. [#1114](https://github.com/galacean/effects-runtime/pull/1114) @wumaolinmaoan
- Refactor: renderer draw geometry matrix setting. [#1119](https://github.com/galacean/effects-runtime/pull/1119) @wumaolinmaoan
  - remove unused material uniform semantics
- Refactor: clean unused shader. [#1122](https://github.com/galacean/effects-runtime/pull/1122) @wumaolinmaoan
- Refactor: remove unused uniform block code. [#1152](https://github.com/galacean/effects-runtime/pull/1152) @wumaolinmaoan
- Refactor: timeline evaluate logic. [#1133](https://github.com/galacean/effects-runtime/pull/1133) @wumaolinmaoan
- Refactor: move gl interface to `GLEngine`. [#1153](https://github.com/galacean/effects-runtime/pull/1153) @wumaolinmaoan
- Refactor: move frame animation and split logic to sprite component. [#1179](https://github.com/galacean/effects-runtime/pull/1179) @wumaolinmaoan
- Refactor: remove item unused speed interface. [#1194](https://github.com/galacean/effects-runtime/pull/1194) @wumaolinmaoan
- Refactor: video end behavior logic. [#1200](https://github.com/galacean/effects-runtime/pull/1200) @ChengYi996
- Refactor: remove player unused create and destroy event. [#1214](https://github.com/galacean/effects-runtime/pull/1214) @wumaolinmaoan
- Refactor: usage of item duration and start. [#1215](https://github.com/galacean/effects-runtime/pull/1215) @wumaolinmaoan
- Refactor: remove item content. [#1216](https://github.com/galacean/effects-runtime/pull/1216) @wumaolinmaoan
- Refactor: white and transparent texture usage. [#1225](https://github.com/galacean/effects-runtime/pull/1225) @wumaolinmaoan

### Fix
- Fix: model wireframe use wrong world matrix. [#1131](https://github.com/galacean/effects-runtime/pull/1131) @wumaolinmaoan
- Fix: float property track bound object issue. [#1127](https://github.com/galacean/effects-runtime/pull/1127) @wumaolinmaoan
- Fix: composition component cannot find the item from id. [#1125](https://github.com/galacean/effects-runtime/pull/1125) @wumaolinmaoan
- Fix: 3d frame test. [#1156](https://github.com/galacean/effects-runtime/pull/1156) @wumaolinmaoan
- Fix: opt composition restart timimg to prevent item flash. [#1175](https://github.com/galacean/effects-runtime/pull/1175) @wumaolinmaoan
- Fix: playables export. [#1187](https://github.com/galacean/effects-runtime/pull/1187) @wumaolinmaoan
- Fix: bezier keyframe converter. [#1197](https://github.com/galacean/effects-runtime/pull/1197) @wumaolinmaoan
- Fix: mute audio when calling goto. [#1210](https://github.com/galacean/effects-runtime/pull/1210) @ChengYi996
- Fix: player create and dispose error process. [#1211](https://github.com/galacean/effects-runtime/pull/1211) @wumaolinmaoan
- Fix: bezier slope calculation issue on first and last key. [#1217](https://github.com/galacean/effects-runtime/pull/1217) @wumaolinmaoan
- Fix: unused `assetManager` is not released. [#1224](https://github.com/galacean/effects-runtime/pull/1224) @wumaolinmaoan
- Fix: `effectsObject` is not removed from engine object instance cache when disposed. [#1232](https://github.com/galacean/effects-runtime/pull/1232) @wumaolinmaoan
- Fix: player restore issue. [#1244](https://github.com/galacean/effects-runtime/pull/1244) @wumaolinmaoan
- Fix: ts type issue. [#1246](https://github.com/galacean/effects-runtime/pull/1246) @wumaolinmaoan
- Fix: resolve conflicts. [#1251](https://github.com/galacean/effects-runtime/pull/1251) @yiiqii
- Fix: loop index problem in ffd shader. [#1255](https://github.com/galacean/effects-runtime/pull/1255) @ChengYi996

### Chore
- Chore: update specification. [#1155](https://github.com/galacean/effects-runtime/pull/1155) @yiiqii
  - Chore: bump spec to 2.6.0-alpha.2. [#1202](https://github.com/galacean/effects-runtime/pull/1202) @wumaolinmaoan
  - Chore: update specification. [#1245](https://github.com/galacean/effects-runtime/pull/1245) @yiiqii
- Chore: engine white texture type. [#1227](https://github.com/galacean/effects-runtime/pull/1227) @wumaolinmaoan

### Test
- Test: add cases. [#1212](https://github.com/galacean/effects-runtime/pull/1212) @yiiqii

## 2.6.9

`2025-10-22`

- Fix: vfx item visible deserialization. [#1241](https://github.com/galacean/effects-runtime/pull/1241) @wumaolinmaoan

## 2.6.8

`2025-10-17`

- Fix: bind pose color value reference issue. [#1231](https://github.com/galacean/effects-runtime/pull/1231) @wumaolinmaoan

## 2.6.7

`2025-10-10`

- Fix: text texture not released issue. [#1222](https://github.com/galacean/effects-runtime/pull/1222) @wumaolinmaoan

## 2.6.6

`2025-09-10`

- Fix: incorrect frame comparison pixel read. [#1180](https://github.com/galacean/effects-runtime/pull/1180) @Fryt1
- Fix: spine bounding box issue. [#1182](https://github.com/galacean/effects-runtime/pull/1182) @wumaolinmaoan

## 2.6.5

`2025-08-29`

- Fix: video `gotoAndStop` func. [#1159](https://github.com/galacean/effects-runtime/pull/1159) @ChengYi996

## 2.6.4

`2025-08-26`

- Fix: add video assets dispose logic. [#1157](https://github.com/galacean/effects-runtime/pull/1157) @wumaolinmaoan

## 2.6.3

`2025-08-22`

- Fix: the adapter returns a string when loading JSON from a relative path in the miniprogram. [#1145](https://github.com/galacean/effects-runtime/pull/1145) @yiiqii
- Fix: plain object judgment. [#1147](https://github.com/galacean/effects-runtime/pull/1147) @wumaolinmaoan

## 2.6.2

`2025-08-15`

- Fix: 3d editor mode demo. [#1112](https://github.com/galacean/effects-runtime/pull/1112) @wumaolinmaoan
- Fix: rendering scale was incorrect after setting the scale of spine. [#1132](https://github.com/galacean/effects-runtime/pull/1132) @wumaolinmaoan
  - Fix: spine start scale issue. [#1136](https://github.com/galacean/effects-runtime/pull/1136) @wumaolinmaoan

## 2.6.1

`2025-08-12`

- Fix: spine set animation list render issue. [#1128](https://github.com/galacean/effects-runtime/pull/1128) @wumaolinmaoan

## 2.6.0

`2025-07-29`

- Feat: add animation graph system. [#1064](https://github.com/galacean/effects-runtime/pull/1064) @wumaolinmaoan
  - Feat: add layer blend node data. [#1086](https://github.com/galacean/effects-runtime/pull/1086) @wumaolinmaoan
  - Chore: update imgui inspector panel. [#1087](https://github.com/galacean/effects-runtime/pull/1087) @wumaolinmaoan
  - Chore: update spec to 2.5.0. [#1091](https://github.com/galacean/effects-runtime/pull/1091) @wumaolinmaoan
  - Chore: update spec to 2.5.1. [#1095](https://github.com/galacean/effects-runtime/pull/1095) @wumaolinmaoan
  - Fix: reset sprite animation time when component disable. [#1092](https://github.com/galacean/effects-runtime/pull/1092) @wumaolinmaoan
  - Fix: 3d json converter type issue. [#1097](https://github.com/galacean/effects-runtime/pull/1097) @wumaolinmaoan
  - Fix: spine setAnimationListLoopEnd invalid issue. [#1099](https://github.com/galacean/effects-runtime/pull/1099) @wumaolinmaoan
  - Fix: migration add json version modify. [#1107](https://github.com/galacean/effects-runtime/pull/1107) @wumaolinmaoan
- Feat: add player and composition play/pause/resume events. [#1079](https://github.com/galacean/effects-runtime/pull/1079) @yiiqii
  - Fix: compatible player update logic, only emit when playing is true. [#1093](https://github.com/galacean/effects-runtime/pull/1093) @yiiqii
  - Chore: revert player update. [#1105](https://github.com/galacean/effects-runtime/pull/1105) @yiiqii
- Feat: drag event support border range invalid. [#1106](https://github.com/galacean/effects-runtime/pull/1106) @yiiqii
- Refactor: transform initialization. [#1076](https://github.com/galacean/effects-runtime/pull/1076) @wumaolinmaoan
- Refactor: mask processor. [#1108](https://github.com/galacean/effects-runtime/pull/1108) @wumaolinmaoan
- Fix: triggering issue of message item during reverse playback. [#1103](https://github.com/galacean/effects-runtime/pull/1103) @wumaolinmaoan
- Chore: remove unused particle-system function. [#1085](https://github.com/galacean/effects-runtime/pull/1085) @yiiqii

## 2.5.6

`2025-07-24`

- Fix: implemented a check for the BOM object in SSR environments before usage. [#1100](https://github.com/galacean/effects-runtime/pull/1100) @yiiqii
- Fix: touchcancel event unbind. [#1096](https://github.com/galacean/effects-runtime/pull/1096) @yiiqii

## 2.5.5

`2025-07-21`

- Fix: revert overflow fix. [#1088](https://github.com/galacean/effects-runtime/pull/1088) @Fryt1

## 2.5.4

`2025-07-17`

- Fix: Resolve the issue where incorrect line count judgment caused the text to shift upwards. [#1080](https://github.com/galacean/effects-runtime/pull/1080) @Fryt1
- Fix: add video.play error processing in loadVideo. [#1081](https://github.com/galacean/effects-runtime/pull/1081) @wumaolinmaoan
- Fix: lockdown mode just check in iOS env. [#1078](https://github.com/galacean/effects-runtime/pull/1078) @yiiqii

## 2.5.3

`2025-07-11`

- Fix: composition autoplay issue. [#1069](https://github.com/galacean/effects-runtime/pull/1069) @wumaolinmaoan
  - Fix: composition play issue. [#1071](https://github.com/galacean/effects-runtime/pull/1071) @wumaolinmaoan
- Fix: bezier path build const bezier easing. [#1070](https://github.com/galacean/effects-runtime/pull/1070) @wumaolinmaoan

## 2.5.2

`2025-07-09`

- Fix: opt canvas dispose logic. [#1067](https://github.com/galacean/effects-runtime/pull/1067) @wumaolinmaoan

## 2.5.1

`2025-07-04`

- Fix: text render issue. [#1062](https://github.com/galacean/effects-runtime/pull/1062) @wumaolinmaoan

## 2.5.0

`2025-07-04`

- Feat: sprite component support custom geometry. [#1021](https://github.com/galacean/effects-runtime/pull/1021) @wumaolinmaoan
  - Fix: sprite geometry split rotate. [#1053](https://github.com/galacean/effects-runtime/pull/1053) @wumaolinmaoan
  - Fix: sprite split rotate issue. [#1055](https://github.com/galacean/effects-runtime/pull/1055) @wumaolinmaoan
- Feat: support custom stats metric callbacks. [#1036](https://github.com/galacean/effects-runtime/pull/1036) @yiiqii
- Feat: add runtime version check. [#1041](https://github.com/galacean/effects-runtime/pull/1041) @yiiqii
- Feat: add alpha mask option. [#1042](https://github.com/galacean/effects-runtime/pull/1042) @wumaolinmaoan
- Refactor: sprite shape geometry generation logic. [#1005](https://github.com/galacean/effects-runtime/pull/1005) @wumaolinmaoan
- Refactor: sprite geometry initialization. [#1048](https://github.com/galacean/effects-runtime/pull/1048) @wumaolinmaoan
- Perf: opt bezier evaluation performance. [#1059](https://github.com/galacean/effects-runtime/pull/1059) @wumaolinmaoan
- Fix: type issues. [#1008](https://github.com/galacean/effects-runtime/pull/1008) @zheeeng
- Fix: optimize Player dispose processing during loadScene. [#1037](https://github.com/galacean/effects-runtime/pull/1037) @wumaolinmaoan
- Fix: baseRender splits processing. [#1046](https://github.com/galacean/effects-runtime/pull/1046) @wumaolinmaoan
- Fix: text autosize. [#1050](https://github.com/galacean/effects-runtime/pull/1050) @Fryt1
- Fix: video update. [#1051](https://github.com/galacean/effects-runtime/pull/1051) @wumaolinmaoan
- Fix: ignore shader textures compile error. [#1054](https://github.com/galacean/effects-runtime/pull/1054) @wumaolinmaoan
- Fix: audio asset loading. [#1056](https://github.com/galacean/effects-runtime/pull/1056) @wumaolinmaoan
- Test: update pre runtime version for test. [#1047](https://github.com/galacean/effects-runtime/pull/1047) @yiiqii

## 2.4.8

`2025-06-27`

- Fix: rich-text character overlapping bug. [#1040](https://github.com/galacean/effects-runtime/pull/1040) @Fryt1
- Fix: composition freeze issue. [#1035](https://github.com/galacean/effects-runtime/pull/1035) @wumaolinmaoan

## 2.4.7

`2025-06-13`

- Fix: pre composition mask migration error. [#1030](https://github.com/galacean/effects-runtime/pull/1030) @wumaolinmaoan
- Fix: video will be downloaded twice when loaded using the assetManager. [#1029](https://github.com/galacean/effects-runtime/pull/1029) @wumaolinmaoan

## 2.4.6

`2025-06-06`

- Fix: particle hitTest is invalid. [#1023](https://github.com/galacean/effects-runtime/pull/1023) @wumaolinmaoan
- Fix: 3d mesh component modifies the original data. [#1022](https://github.com/galacean/effects-runtime/pull/1022) @wumaolinmaoan

## 2.4.5

`2025-05-28`

- Fix: spine and particle mask. [#1018](https://github.com/galacean/effects-runtime/pull/1018) @wumaolinmaoan

## 2.4.4

`2025-05-28`

- Fix: Fixed the issue with Spine blend mode. [#1011](https://github.com/galacean/effects-runtime/pull/1011) @RGCHN
- Fix: old json texture mask migration. [#1012](https://github.com/galacean/effects-runtime/pull/1012) @wumaolinmaoan
  - Fix: alpha mask default value. [#1013](https://github.com/galacean/effects-runtime/pull/1013) @wumaolinmaoan

## 2.4.3

`2025-05-21`

- Fix: harmony device detection. [#1006](https://github.com/galacean/effects-runtime/pull/1006) @wumaolinmaoan

## 2.4.2

`2025-05-16`

- Fix: The video does not replay and flickers during loop playback. [#995](https://github.com/galacean/effects-runtime/pull/995) @yuufen
- Fix: rich text plugin name migration. [#999](https://github.com/galacean/effects-runtime/pull/999) @wumaolinmaoan

## 2.4.1

`2025-05-15`

- Fix: mask is still drawn when the component is not activated. [#993](https://github.com/galacean/effects-runtime/pull/993) @wumaolinmaoan
- Fix: recover when plugins not import will console the install tips. [#991](https://github.com/galacean/effects-runtime/pull/991) @yiiqii
- Fix: mask value distribution cache error. [#989](https://github.com/galacean/effects-runtime/pull/989) @wumaolinmaoan
- Fix: loaded composition array order is wrong. [#990](https://github.com/galacean/effects-runtime/pull/990) @wumaolinmaoan

## 2.4.0

`2025-05-14`

- Feat: Image masks and directional masks. [#901](https://github.com/galacean/effects-runtime/pull/901) @RGCHN
  - Feat: support mask render. [#982](https://github.com/galacean/effects-runtime/pull/982) @wumaolinmaoan
  - Fix: remove `setMaskMode` color mask parameter. [#984](https://github.com/galacean/effects-runtime/pull/984) @wumaolinmaoan
  - Fix: Added version conversion handling for masks. [#940](https://github.com/galacean/effects-runtime/pull/940) @RGCHN
  - Fix: Enhanced compatibility for mask data in rich text elements. [#952](https://github.com/galacean/effects-runtime/pull/952) @RGCHN
  - Fix: mask draw order. [#977](https://github.com/galacean/effects-runtime/pull/977) @wumaolinmaoan
- Feat: shape support anchor and renderer settings. [#954](https://github.com/galacean/effects-runtime/pull/954) @wumaolinmaoan
- Feat: root item support multiple components. [#957](https://github.com/galacean/effects-runtime/pull/957) @wumaolinmaoan
- Refactor: remove redundant properties in `BaseRenderComponent`. [#941](https://github.com/galacean/effects-runtime/pull/941) @wumaolinmaoan
  - Refactor: remove composition source manager. [#945](https://github.com/galacean/effects-runtime/pull/945) @wumaolinmaoan
  - Refactor: `baseRenderComponent` material create. [#949](https://github.com/galacean/effects-runtime/pull/949) @wumaolinmaoan
  - Refactor: `baseRenderComponent` `setItem` logic. [#950](https://github.com/galacean/effects-runtime/pull/950) @wumaolinmaoan
  - Fix: 3d frame test. [#959](https://github.com/galacean/effects-runtime/pull/959) @wumaolinmaoan
- Refactor: effectsObject deserialization logic. [#961](https://github.com/galacean/effects-runtime/pull/961) @wumaolinmaoan
- Refactor: interact message trigger logic. [#973](https://github.com/galacean/effects-runtime/pull/973) @wumaolinmaoan
  - Fix: unit test. [#983](https://github.com/galacean/effects-runtime/pull/983) @wumaolinmaoan
- Fix: old shape data null check. [#960](https://github.com/galacean/effects-runtime/pull/960) @wumaolinmaoan
- Fix: interact item start time judgment. [#962](https://github.com/galacean/effects-runtime/pull/962) @wumaolinmaoan
  - Revert. [#970](https://github.com/galacean/effects-runtime/pull/970) @wumaolinmaoan
- Chore: add hit test demo page. [#955](https://github.com/galacean/effects-runtime/pull/955) @wumaolinmaoan
- Chore: update spec and resource-detection. [#958](https://github.com/galacean/effects-runtime/pull/958) @yiiqii

## 2.3.6

`2025-05-13`

- Fix: video pause error. [#985](https://github.com/galacean/effects-runtime/pull/985) @wumaolinmaoan

## 2.3.5

`2025-05-12`

- Fix: player hit test. [#974](https://github.com/galacean/effects-runtime/pull/974) @wumaolinmaoan
- Fix: Fixed the rendering issue with Spine blending modes. [#972](https://github.com/galacean/effects-runtime/pull/972) @RGCHN

## 2.3.4

`2025-05-09`

- Fix: The spine cannot loop the last action. [#965](https://github.com/galacean/effects-runtime/pull/965) @RGCHN
- Test: add shape k frame property unit test. [#939](https://github.com/galacean/effects-runtime/pull/939) @wumaolinmaoan

## 2.3.3

`2025-04-18`

- Fix: custom shape do not draw the last segment when not closed. [#951](https://github.com/galacean/effects-runtime/pull/951) @wumaolinmaoan

## 2.3.2

`2025-04-13`

- Fix: camera rotation initialization. [#942](https://github.com/galacean/effects-runtime/pull/942) @wumaolinmaoan

## 2.3.1

`2025-04-03`

- Fix: shape control point use relative coordinates. [#930](https://github.com/galacean/effects-runtime/pull/930) @wumaolinmaoan
- Fix: scene load autoplay options invalid. [#931](https://github.com/galacean/effects-runtime/pull/931) @wumaolinmaoan
- Fix: webgl restore. [#932](https://github.com/galacean/effects-runtime/pull/932) @wumaolinmaoan

## 2.3.0

`2025-04-02`

- Feat: Added logic for Android to default to using WebGL2. [#861](https://github.com/galacean/effects-runtime/pull/861) @RGCHN
- Feat: Extended the `setTexture` method to support direct input of resource URLs. [#862](https://github.com/galacean/effects-runtime/pull/862) @Sruimeng
- Feat: shape component support multi-shape and stroke attribute. [#870](https://github.com/galacean/effects-runtime/pull/870) @wumaolinmaoan
  - Feat: shape support both stroke and fill. [#899](https://github.com/galacean/effects-runtime/pull/899) @wumaolinmaoan
  - Feat: support custom shape close attribute. [#902](https://github.com/galacean/effects-runtime/pull/902) @wumaolinmaoan
  - Fix: shape bounding box error when draw line. [#896](https://github.com/galacean/effects-runtime/pull/896) @wumaolinmaoan
  - Fix: primitive shape default close path and build line return Nan when dist is zero. [#920](https://github.com/galacean/effects-runtime/pull/920) @wumaolinmaoan
- Feat: add vector2 curve. [#878](https://github.com/galacean/effects-runtime/pull/878) @wumaolinmaoan
- Feat: support rectangle roundness. [#891](https://github.com/galacean/effects-runtime/pull/891) @wumaolinmaoan
- Feat: support vector animation. [#882](https://github.com/galacean/effects-runtime/pull/882) @wumaolinmaoan
  - Refactor: remove vector property mixer setZero function call. [#883](https://github.com/galacean/effects-runtime/pull/883) @wumaolinmaoan
  - Feat: primitive shape support key frame animation. [#884](https://github.com/galacean/effects-runtime/pull/884) @wumaolinmaoan
- Feat: particle follow emitter transform. [#887](https://github.com/galacean/effects-runtime/pull/887) @wumaolinmaoan
- Feat: composition component add pause and resume. [#903](https://github.com/galacean/effects-runtime/pull/903) @wumaolinmaoan
- Feat: Added an `onError` parameter to the `Player` initialization options to capture all exceptions during `new Player` or `loadScene`. [#905](https://github.com/galacean/effects-runtime/pull/905) @yiiqii
- Feat: Support for dynamically modifying the maximum number of particles. [#913](https://github.com/galacean/effects-runtime/pull/913) @RGCHN
  - Feat: opt max particles properties name and note. [#918](https://github.com/galacean/effects-runtime/pull/918) @wumaolinmaoan
- Feat: Exposed video play and pause methods of the multimedia plugin and fixed video freeze logic. [#871](https://github.com/galacean/effects-runtime/pull/871) @Sruimeng
- Feat: enhance video component for transparent video support. [#888](https://github.com/galacean/effects-runtime/pull/888) @Sruimeng
  - Fix: improve alpha blending in transparent video shader. [#907](https://github.com/galacean/effects-runtime/pull/907) @Sruimeng
- Feat: Added implementation for unsupported methods in the rich text component. [#892](https://github.com/galacean/effects-runtime/pull/892) @Sruimeng
- Feat: Added support for text overflow modes and optimized text line count calculations. [#898](https://github.com/galacean/effects-runtime/pull/898) @Sruimeng
  - Fix: Fixed issues with text component line count calculation and font description logic. [#927](https://github.com/galacean/effects-runtime/pull/927) @Sruimeng
- Feat(rich-text): Added support for rich text size parameters and refactored text rendering logic. [#900](https://github.com/galacean/effects-runtime/pull/900) @Sruimeng
- Feat(rich-text): Supported letter spacing adjustments and optimized text rendering logic. [#906](https://github.com/galacean/effects-runtime/pull/906) @Sruimeng
- Fix: camera view matrix calculate. [#912](https://github.com/galacean/effects-runtime/pull/912) @wumaolinmaoan
- Fix: Improved the processing of colors and uniform variables in `ThreeMaterial`. [#917](https://github.com/galacean/effects-runtime/pull/917) @Sruimeng
- Fix: geometry bounding box. [#915](https://github.com/galacean/effects-runtime/pull/915) @wumaolinmaoan
- Fix: camera gesture rotation. [#926](https://github.com/galacean/effects-runtime/pull/926) @wumaolinmaoan
- Refactor: Refactored the `version31Migration` function and its calculation location. [#890](https://github.com/galacean/effects-runtime/pull/890) @Sruimeng
- Refactor: base render component set color use math.Color type. [#908](https://github.com/galacean/effects-runtime/pull/908) @wumaolinmaoan
  - Fix: sprite color unit test. [#910](https://github.com/galacean/effects-runtime/pull/910) @wumaolinmaoan
- Refactor: Scene load and pre composition instantiation logic. [#909](https://github.com/galacean/effects-runtime/pull/909) @wumaolinmaoan
  - Refactor: Refactored the THREE plugin to follow the Player's `loadScene` multi-composition changes. [#928](https://github.com/galacean/effects-runtime/pull/928) @yiiqii
    - test: Added frame comparison test cases.
    - fix: typo issue
  - Refactor: plugin system register and precompile logic. [#922](https://github.com/galacean/effects-runtime/pull/922) @wumaolinmaoan
    - fix 3d rendering error caused by precompile timing
  - Fix: composition index issue. [#921](https://github.com/galacean/effects-runtime/pull/921) @yiiqii
  - Fix: 3d unit test. [#923](https://github.com/galacean/effects-runtime/pull/923) @wumaolinmaoan
- Perf: Removed the `string-hash` dependency, unifying the use of internal methods. [#877](https://github.com/galacean/effects-runtime/pull/877) @yiiqii
- Build: Minified the output for mini-programs. [#911](https://github.com/galacean/effects-runtime/pull/911) @yiiqii
- Chore: Replaced the resources used in the Spine multi-composition demo. [#919](https://github.com/galacean/effects-runtime/pull/919) @RGCHN

## 2.2.7

`2025-02-28`

- Fix: The sampling of the curve's start and end points does not differentiate between types of keyframes. [#889](https://github.com/galacean/effects-runtime/pull/889) @RGCHN

## 2.2.6

`2025-02-21`

- Fix: Corrected the name of the rich text plugin. [#873](https://github.com/galacean/effects-runtime/pull/873) @Sruimeng
- Fix: Fixed the error at the end of the freeze frame keyframe. [#876](https://github.com/galacean/effects-runtime/pull/876) @RGCHN
- Fix: Resolved an error in the event system after the player is destroyed. [#872](https://github.com/galacean/effects-runtime/pull/872) @Sruimeng
- Chore(deps): bump @vvfx/resource-detection to 0.7.1. [#875](https://github.com/galacean/effects-runtime/pull/875) @yiiqii

## 2.2.5

`2025-02-14`

- Fix: Resolved the issue where rich text rendering resulted in a blank screen. [#857](https://github.com/galacean/effects-runtime/pull/857) @Sruimeng
- Fix: Eliminated the logic where an additional particle was removed upon clicking. [#863](https://github.com/galacean/effects-runtime/pull/863) @RGCHN
- Fix: Removed the logic where an HTTP request response code of 0 indicated success. [#860](https://github.com/galacean/effects-runtime/pull/860) @RGCHN
- Fix: 3d mesh max joint and camera rotation error. [#858](https://github.com/galacean/effects-runtime/pull/858) @wumaolinmaoan

## 2.2.4

`2025-02-07`

- Fix: update texture and material in TextComponentBase. [#855](https://github.com/galacean/effects-runtime/pull/855) @Sruimen

## 2.2.3

`2025-02-07`

- Fix: interact item drag invalid when delayed. [#849](https://github.com/galacean/effects-runtime/pull/849) @wumaolinmaoan
- Fix: Resolve the issue with text masking. [#848](https://github.com/galacean/effects-runtime/pull/848) @Sruimeng
- Fix: opt render level filter logic. [#844](https://github.com/galacean/effects-runtime/pull/844) @wumaolinmaoan
- Chore: add gl lost check when framebuffer failed. [#841](https://github.com/galacean/effects-runtime/pull/841) @wumaolinmaoan

## 2.2.2

`2025-01-13`

- Chore: add framebuffer creation failed error. [#836](https://github.com/galacean/effects-runtime/pull/836) @wumaolinmaoan

## 2.2.1

`2025-01-03`

- Fix: Resolved the issue of bold font in rich text on Android devices. [#824](https://github.com/galacean/effects-runtime/pull/824) @Sruimeng
- Fix: bounding box offset. [#822](https://github.com/galacean/effects-runtime/pull/822) @wumaolinmaoan

## 2.2.0

`2024-12-31`

- Feat: Enhanced rich text size handling, with support for vertical text alignment. [#789](https://github.com/galacean/effects-runtime/pull/789) @Sruimeng
- Feat: Added `overflow` interface for rich text. [#813](https://github.com/galacean/effects-runtime/pull/813) @Sruimeng
- Feat: Introduced parameters to disable `avif/webp` formats. [#805](https://github.com/galacean/effects-runtime/pull/805) @RGCHN
- Feat: Exported the rich-text-loader module. [#814](https://github.com/galacean/effects-runtime/pull/814) @yiiqii
- Refactor: Refactored the initialization parameters for the Stats plugin to support custom containers and visibility options. [#798](https://github.com/galacean/effects-runtime/pull/798) @yiiqii
- Refactor: timeline playables structure. [#788](https://github.com/galacean/effects-runtime/pull/788) @wumaolinmaoan
- Perf: opt timeline evaluate performance. [#809](https://github.com/galacean/effects-runtime/pull/809) @wumaolinmaoan
- Fix: item render order. [#816](https://github.com/galacean/effects-runtime/pull/816) @wumaolinmaoan
- Fix: Fixed an issue where WebGL creation failure caused errors during player destruction. [#817](https://github.com/galacean/effects-runtime/pull/817) @Sruimeng
- Fix: Resolved errors related to threejs rendering. [#818](https://github.com/galacean/effects-runtime/pull/818) @Sruimeng
- Chore: upgrade devDependencies. [#793](https://github.com/galacean/effects-runtime/pull/793) @yiiqii

## 2.1.5

`2024-12-27`

- Fix: Resolve the issue with message element triggering. [#801](https://github.com/galacean/effects-runtime/pull/801) @Sruimeng
  - Fix: message item triggering issue caused by time accuracy. [#804](https://github.com/galacean/effects-runtime/pull/804) @wumaolinmaoan
- Fix: player fps setting. [#802](https://github.com/galacean/effects-runtime/pull/802) @wumaolinmaoan

## 2.1.4

`2024-12-20`

- Perf: opt sprite shader alpha clip performance. [#794](https://github.com/galacean/effects-runtime/pull/794) @wumaolinmaoan
- Test: Enhance certain unit test types and optimize the messaging for frame comparison failures. [#792](https://github.com/galacean/effects-runtime/pull/792) @yiiqii

## 2.1.3

`2024-12-16`

- Perf: opt particle rotation calculate performance. [#787](https://github.com/galacean/effects-runtime/pull/787) @wumaolinmaoan
- Fix: Resolved the issue with custom fonts in rich text. [#784](https://github.com/galacean/effects-runtime/pull/784) @Sruimeng
- Fix: restore default font settings in richtext component rendering. [#781](https://github.com/galacean/effects-runtime/pull/781) @Sruimeng
- Fix: particle system rotation over lifetime always exist. [#779](https://github.com/galacean/effects-runtime/pull/779) @wumaolinmaoan
- Fix: Added a notification to install when using newly added plugins. [#778](https://github.com/galacean/effects-runtime/pull/778) @yiiqii
- Fix: support rich text type in player and enhance rich text component. [#777](https://github.com/galacean/effects-runtime/pull/777) @Sruimeng
- Fix: Implemented a check for the BOM object in SSR environments before usage. [#767](https://github.com/galacean/effects-runtime/pull/767) @RGCHN
  - Refactor: avoid BOM access when server-side rendering. [#782](https://github.com/galacean/effects-runtime/pull/782) @PeachScript
  - Fix: return can only be used within a function body. [#783](https://github.com/galacean/effects-runtime/pull/783) @yiiqii
- Fix: texture source from cache error. [#775](https://github.com/galacean/effects-runtime/pull/775) @wumaolinmaoan
- Fix: sprite billboard. [#774](https://github.com/galacean/effects-runtime/pull/774) @wumaolinmaoan
- Fix: track bindings are set incorrectly when there are reused precompositions. [#773](https://github.com/galacean/effects-runtime/pull/773) @wumaolinmaoan
- Test: Reorganized and refined the code for frame comparison tests. [#780](https://github.com/galacean/effects-runtime/pull/780) @yiiqii
- Chore: imgui add node graph. [#786](https://github.com/galacean/effects-runtime/pull/786) @wumaolinmaoan

## 2.1.2

`2024-11-29`

- Fix: Optimized the calculation logic for the player's dimensions to ensure accurate width and height retrieval across various environments. [#762](https://github.com/galacean/effects-runtime/pull/762) @Sruimeng
- Fix: composition setVisible and texture load error. [#764](https://github.com/galacean/effects-runtime/pull/764) @wumaolinmaoan
- Fix: interact mesh rendering has offset. [#768](https://github.com/galacean/effects-runtime/pull/768) @wumaolinmaoan
- Chore: update frame test old player versio. [#770](https://github.com/galacean/effects-runtime/pull/770) @wumaolinmaoan
- Chore: imgui add object field. [#771](https://github.com/galacean/effects-runtime/pull/771) @wumaolinmaoan
  - opt imgui assets loading logic
- Chore: add imgui widgets. [#765](https://github.com/galacean/effects-runtime/pull/765) @wumaolinmaoan

## 2.1.1

`2024-11-26`

- Fix: spine transform update. [#758](https://github.com/galacean/effects-runtime/pull/758) @wumaolinmaoan
  - fix: interact mesh render error
  - fix: shape data null check
  - fix: composition not rendered when auto play false
  - Fix: player auto play false rendering. [#759](https://github.com/galacean/effects-runtime/pull/759) @wumaolinmaoan
- Fix: time precision issues caused by floating point errors. [#757](https://github.com/galacean/effects-runtime/pull/757) @wumaolinmaoan

## 2.1.0

`2024-11-20`

- Feat: cpu particle system. [#613](https://github.com/galacean/effects-runtime/pull/613) @wumaolinmaoan
  - Feat: Added compilation time statistics. [#660](https://github.com/galacean/effects-runtime/pull/660) @yiiqii
  - Refactor: expand particle calculation function. [#632](https://github.com/galacean/effects-runtime/pull/632) @wumaolinmaoan
  - Perf: opt CPU particle computing performance. [#623](https://github.com/galacean/effects-runtime/pull/623) @wumaolinmaoan
  - Perf: reduce object gc during particle update. [#627](https://github.com/galacean/effects-runtime/pull/627) @wumaolinmaoan
  - Perf: opt particle calculation performance. [#644](https://github.com/galacean/effects-runtime/pull/644) @wumaolinmaoan
  - Fix: particle linear move calculate. [#641](https://github.com/galacean/effects-runtime/pull/641) @wumaolinmaoan
  - Fix: unit test and particle draw count warning. [#654](https://github.com/galacean/effects-runtime/pull/654) @wumaolinmaoan
  - Fix: composition time reset. [#658](https://github.com/galacean/effects-runtime/pull/658) @wumaolinmaoan
  - Fix: particle reset. [#659](https://github.com/galacean/effects-runtime/pull/659) @wumaolinmaoan
- Feat: effect component uses track time. [#640](https://github.com/galacean/effects-runtime/pull/640) @wumaolinmaoan
- Feat: support diffuse render mode and add demo for editor mode. [#643](https://github.com/galacean/effects-runtime/pull/643) @liuxi150
- Feat: bloom support transparency. [#651](https://github.com/galacean/effects-runtime/pull/651) @wumaolinmaoan
- Feat: add shape component. [#665](https://github.com/galacean/effects-runtime/pull/665) @wumaolinmaoan
  - Feat: add curve property track. [#679](https://github.com/galacean/effects-runtime/pull/679) @wumaolinmaoan
  - Feat: add rect shape. [#685](https://github.com/galacean/effects-runtime/pull/685) @wumaolinmaoan
  - Feat: add shape component hit test. [#698](https://github.com/galacean/effects-runtime/pull/698) @wumaolinmaoan
  - Feat: add support for shape property in item renderer. [#696](https://github.com/galacean/effects-runtime/pull/696) @Sruimeng
  - Feat: add poly star shape. [#705](https://github.com/galacean/effects-runtime/pull/705) @wumaolinmaoan
  - Feat: shape component support fill color. [#715](https://github.com/galacean/effects-runtime/pull/715) @wumaolinmaoan
  - Feat: shape component support alpha blend. [#754](https://github.com/galacean/effects-runtime/pull/754) @wumaolinmaoan
  - Fix: shape bounding box. [#703](https://github.com/galacean/effects-runtime/pull/703) @wumaolinmaoan
  - Fix: rect shape drawing and bounding box. [#723](https://github.com/galacean/effects-runtime/pull/723) @wumaolinmaoan
  - Fix: shape mask. [#729](https://github.com/galacean/effects-runtime/pull/729) @wumaolinmaoan
- Feat: Added audio and video plugins. [#666](https://github.com/galacean/effects-runtime/pull/666) @Sruimeng
  - Feat(mutilmedia): Added logic to check autoplay permissions for audio and video loaders. [#680](https://github.com/galacean/effects-runtime/pull/680) @Sruimeng
  - Feat: add autoplay permission check in audio and video loaders. [#713](https://github.com/galacean/effects-runtime/pull/713) @Sruimeng
  - Refactor: Optimized the invocation logic of plugin assets. [#682](https://github.com/galacean/effects-runtime/pull/682) @yiiqii
  - Fix(video): Fixed the issue where video rendering did not align with element end behavior. [#690](https://github.com/galacean/effects-runtime/pull/690) @Sruimeng
  - Fix: Fixed support for masks in the video component. [#731](https://github.com/galacean/effects-runtime/pull/731) @Sruimeng
  - Fix: Fixed audio and video loading plugins, simplified precompilation logic, and enhanced video playback control. [#736](https://github.com/galacean/effects-runtime/pull/736) @Sruimeng
- Feat: add material track. [#683](https://github.com/galacean/effects-runtime/pull/683) @wumaolinmaoan
- Feat: improve the track binding update. [#688](https://github.com/galacean/effects-runtime/pull/688) @wumaolinmaoan
- Feat: add color and vector4 track. [#691](https://github.com/galacean/effects-runtime/pull/691) @wumaolinmaoan
- Feat: Added an interface to modify the drag range of interactive elements. [#689](https://github.com/galacean/effects-runtime/pull/689) @RGCHN
- Feat: add vector4 property mixer. [#692](https://github.com/galacean/effects-runtime/pull/692) @wumaolinmaoan
- Feat: editor mode support external skybox. [#697](https://github.com/galacean/effects-runtime/pull/697) @liuxi150
- Feat: fake 3d component. [#701](https://github.com/galacean/effects-runtime/pull/701) @wumaolinmaoan
- Feat: property clip use normalized time. [#714](https://github.com/galacean/effects-runtime/pull/714) @wumaolinmaoan
- Feat: item active setting. [#716](https://github.com/galacean/effects-runtime/pull/716) @wumaolinmaoan
  - fix: ref compostion `setVisible()` invalid
- Feat: material add color and mainTexture interface. [#722](https://github.com/galacean/effects-runtime/pull/722) @wumaolinmaoan
- Feat: Added rich text plugin. [#704](https://github.com/galacean/effects-runtime/pull/704) @Sruimeng
  - Fix: update default text value and adjust scaling in rich text component. [#739](https://github.com/galacean/effects-runtime/pull/739) @Sruimeng
  - Fix: the reporting words for unexpected parse result. [#745](https://github.com/galacean/effects-runtime/pull/745) @zheeeng
  - Fix: Added a space when rich text contains only newline characters and optimized dirty flag handling with no content. [#749](https://github.com/galacean/effects-runtime/pull/749) @Sruimeng
- Feat: add goto event for composition and improve texture cleanup on destroy. [#743](https://github.com/galacean/effects-runtime/pull/743) @Sruimeng
- Feat: timeline asset add flattened tracks property. [#748](https://github.com/galacean/effects-runtime/pull/748) @wumaolinmaoan
- Refactor: remove processTextures dependency on engine. [#662](https://github.com/galacean/effects-runtime/pull/662) @wumaolinmaoan
- Refactor: vfx item find use BFS. [#667](https://github.com/galacean/effects-runtime/pull/667) @wumaolinmaoan
- Refactor: Removed redundant `imgUsage` and `usedImages` logic. [#672](https://github.com/galacean/effects-runtime/pull/672) @yiiqii
  - fix(demo): Unified local demo resources under the public directory.
  - style(type): Standardized the shape type.
- Refactor: unify item parent setup. [#681](https://github.com/galacean/effects-runtime/pull/681) @liuxi150
- Refactor: composition component create. [#669](https://github.com/galacean/effects-runtime/pull/669) @wumaolinmaoan
- Refactor: post processing setting. [#686](https://github.com/galacean/effects-runtime/pull/686) @wumaolinmaoan
  - Refactor: shape and post process volume data. [#717](https://github.com/galacean/effects-runtime/pull/717) @wumaolinmaoan
  - Fix(demo): post processing gui create issue. [#695](https://github.com/galacean/effects-runtime/pull/695) @yiiqii
- Refactor: clean model tree item. [#687](https://github.com/galacean/effects-runtime/pull/687) @liuxi150
- Refactor: opt shader variant create logic. [#712](https://github.com/galacean/effects-runtime/pull/712) @wumaolinmaoan
  - optimize judgment logic to avoid repeated creation of shader variants
- Refactor: color and vector4 curve value. [#730](https://github.com/galacean/effects-runtime/pull/730) @wumaolinmaoan
- Refactor: opt global uniforms setting perfromance. [#735](https://github.com/galacean/effects-runtime/pull/735) @wumaolinmaoan
  - add `effects_WorldSpaceCameraPos` shader built-in property
- Refactor: opt render frame add render component logic. [#747](https://github.com/galacean/effects-runtime/pull/747) @wumaolinmaoan
- Perf: opt lifetime function performance. [#596](https://github.com/galacean/effects-runtime/pull/596) @wumaolinmaoan
- Fix: player adds composition timing. [#635](https://github.com/galacean/effects-runtime/pull/635) @wumaolinmaoan
- Fix: Supplemented the adaptation of `TextDecoder`. [#642](https://github.com/galacean/effects-runtime/pull/642) @yiiqii
- Fix: `onStart` is called twice. [#645](https://github.com/galacean/effects-runtime/pull/645) @wumaolinmaoan
- Fix: composition reverse delay. [#648](https://github.com/galacean/effects-runtime/pull/648) @wumaolinmaoan
- Fix: remove unnecessary alpha multiplication in color grading. [#653](https://github.com/galacean/effects-runtime/pull/653) @wumaolinmaoan
- Fix: image asset load error. [#663](https://github.com/galacean/effects-runtime/pull/663) @wumaolinmaoan
- Fix: Fixed the issue with `AssetManager` loading JSON objects. [#668](https://github.com/galacean/effects-runtime/pull/668) @yiiqii
  - style(type): Standardized `Image` and `Assets` data types and improved related `AssetManager` types.
  - test: Added unit tests for `AssetManager` and `loadScene`.
  - style: Unified the use of built-in objects as defined in the spec.
- Fix: Fixed particle rendering issues with threejs & video replay issues. [#684](https://github.com/galacean/effects-runtime/pull/684) @Sruimeng
- Fix: interact item click invalid when composition restart. [#693](https://github.com/galacean/effects-runtime/pull/693) @wumaolinmaoan
- Fix: Added player `pause` event. [#700](https://github.com/galacean/effects-runtime/pull/700) @yiiqii
  - docs: Added related tsdoc.
- Fix: Fixed Spine element masking issues. [#706](https://github.com/galacean/effects-runtime/pull/706) @RGCHN
- Fix: on end called too early. [#711](https://github.com/galacean/effects-runtime/pull/711) @wumaolinmaoan
- Fix: message interact item. [#721](https://github.com/galacean/effects-runtime/pull/721) @wumaolinmaoan
- Fix: Added a check before using the downgrade plugin `window`. [#728](https://github.com/galacean/effects-runtime/pull/728) @RGCHN
- Fix: playable asset export. [#737](https://github.com/galacean/effects-runtime/pull/737) @wumaolinmaoan
- Fix: color property track create wrong mixer. [#738](https://github.com/galacean/effects-runtime/pull/738) @wumaolinmaoan
- Chore: imgui add show canvas menu button. [#652](https://github.com/galacean/effects-runtime/pull/652) @wumaolinmaoan
- Chore: Removed the dynamic data logic when `loadScene` is a scene object. [#678](https://github.com/galacean/effects-runtime/pull/678) @yiiqii
- Chore: update specification. [#694](https://github.com/galacean/effects-runtime/pull/694) @wumaolinmaoan
- Chore: unit test add canvas display. [#724](https://github.com/galacean/effects-runtime/pull/724) @wumaolinmaoan
- Chore: add half float texture support check. [#725](https://github.com/galacean/effects-runtime/pull/725) @wumaolinmaoan
- Chore: remove item duration zero error check. [#732](https://github.com/galacean/effects-runtime/pull/732) @wumaolinmaoan
- Chore: opt composition start logic. [#742](https://github.com/galacean/effects-runtime/pull/742) @wumaolinmaoan
- Chore: remove test shape interface. [#744](https://github.com/galacean/effects-runtime/pull/744) @wumaolinmaoan
- Chore: update resource-detection and fix type issue. [#752](https://github.com/galacean/effects-runtime/pull/752) @yiiqii
- Test: Enhanced dynamic video unit tests for `AssetManager`. [#661](https://github.com/galacean/effects-runtime/pull/661) @yiiqii
- Style: Unified the enumeration input types for `effectsClass`. [#677](https://github.com/galacean/effects-runtime/pull/677) @yiiqii

## 2.0.7

`2024-10-30`

- Fix: Resolve the Spine element masking issue. [#706](https://github.com/galacean/effects-runtime/pull/706) @RGCHN
- Fix: Remove unused code related to the render error queue in the Player class. [#664](https://github.com/galacean/effects-runtime/pull/664) @Sruimeng

## 2.0.6

`2024-09-13`

- Fix: Extend support for TextDecoder compatibility. [#642](https://github.com/galacean/effects-runtime/pull/642) @yiiqii

## 2.0.5

`2024-09-10`

- Fix: sprite unit test. [#636](https://github.com/galacean/effects-runtime/pull/636) @wumaolinmaoan
- Fix: draw count value error. [#625](https://github.com/galacean/effects-runtime/pull/625) @wumaolinmaoan
- Fix: timeline clip end judgment. [#626](https://github.com/galacean/effects-runtime/pull/626) @wumaolinmaoan
- Fix: Adjusted the judgment for Player disposal to prevent errors during Texture initialization. [#616](https://github.com/galacean/effects-runtime/pull/616) @yiiqii
- Fix: revert busrt once and disabled property. [#615](https://github.com/galacean/effects-runtime/pull/615) @yiiqii
- Fix: materal uniform dirty flag setting when shader changed. [#614](https://github.com/galacean/effects-runtime/pull/614) @wumaolinmaoan

## 2.0.4

`2024-08-30`

- Fix: shader compile check on return will block code execute. [#609](https://github.com/galacean/effects-runtime/pull/609) @yiiqii
- Fix: shader program set twice on async compile. [#608](https://github.com/galacean/effects-runtime/pull/608) @wumaolinmaoan
- Fix: particle render on composition restart. [#607](https://github.com/galacean/effects-runtime/pull/607) @wumaolinmaoan
- Fix: Resolve issue with variable text not applying correctly. [#606](https://github.com/galacean/effects-runtime/pull/606) @Sruimeng
- Fix: Correct reverse playback and frame comparison issues. [#598](https://github.com/galacean/effects-runtime/pull/598) @RGCHN
- Fix: subcomposition end behavior not rendering as expected. [#605](https://github.com/galacean/effects-runtime/pull/605) @wumaolinmaoan
- Fix: effect material depthTest and depthMask default value. [#602](https://github.com/galacean/effects-runtime/pull/602) @wumaolinmaoan
- Fix: reset fps when renderLevel update. [#600](https://github.com/galacean/effects-runtime/pull/600) @yiiqii
- Fix: runtime 2.0 component export. [#597](https://github.com/galacean/effects-runtime/pull/597) @wumaolinmaoan
- Fix: stats should dispose when player is dispose. [#599](https://github.com/galacean/effects-runtime/pull/599) @yiiqii
- Chore: Improve error messaging for failed video loading. [#577](https://github.com/galacean/effects-runtime/pull/577) @Sruimeng

## 2.0.3

`2024-08-26`

- Fix: frame animation loop on composition restart. [#588](https://github.com/galacean/effects-runtime/pull/588) @wumaolinmaoan

## 2.0.2

`2024-08-23`

- Fix: Migration of text item animation track. [#584](https://github.com/galacean/effects-runtime/pull/584) @wumaolinmaoan

## 2.0.1

`2024-08-23`

- Fix: Frame animation loop. [#580](https://github.com/galacean/effects-runtime/pull/580) @wumaolinmaoan

## 2.0.0

`2024-08-22`

- Refactor: componentization transformation. [#47](https://github.com/galacean/effects-runtime/pull/47) [#62](https://github.com/galacean/effects-runtime/pull/62) [#71](https://github.com/galacean/effects-runtime/pull/71) [#72](https://github.com/galacean/effects-runtime/pull/72) [#73](https://github.com/galacean/effects-runtime/pull/73) [#81](https://github.com/galacean/effects-runtime/pull/81) [#94](https://github.com/galacean/effects-runtime/pull/94) [#161](https://github.com/galacean/effects-runtime/pull/161) [#163](https://github.com/galacean/effects-runtime/pull/163) [#177](https://github.com/galacean/effects-runtime/pull/177) [#191](https://github.com/galacean/effects-runtime/pull/191) [#192](https://github.com/galacean/effects-runtime/pull/192) [#194](https://github.com/galacean/effects-runtime/pull/194) [#196](https://github.com/galacean/effects-runtime/pull/196) [#197](https://github.com/galacean/effects-runtime/pull/197) [#204](https://github.com/galacean/effects-runtime/pull/204) [#205](https://github.com/galacean/effects-runtime/pull/205) [#213](https://github.com/galacean/effects-runtime/pull/213) [#225](https://github.com/galacean/effects-runtime/pull/225) [#228](https://github.com/galacean/effects-runtime/pull/228) [#229](https://github.com/galacean/effects-runtime/pull/229) [#232](https://github.com/galacean/effects-runtime/pull/232) [#234](https://github.com/galacean/effects-runtime/pull/234) [#237](https://github.com/galacean/effects-runtime/pull/237) [#238](https://github.com/galacean/effects-runtime/pull/238) [#239](https://github.com/galacean/effects-runtime/pull/239) [#241](https://github.com/galacean/effects-runtime/pull/241) [#250](https://github.com/galacean/effects-runtime/pull/250) [#253](https://github.com/galacean/effects-runtime/pull/253) [#254](https://github.com/galacean/effects-runtime/pull/254) [#255](https://github.com/galacean/effects-runtime/pull/255) [#266](https://github.com/galacean/effects-runtime/pull/266) [#265](https://github.com/galacean/effects-runtime/pull/265) [#267](https://github.com/galacean/effects-runtime/pull/267) [#269](https://github.com/galacean/effects-runtime/pull/269) [#273](https://github.com/galacean/effects-runtime/pull/273) [#279](https://github.com/galacean/effects-runtime/pull/279) [#281](https://github.com/galacean/effects-runtime/pull/281) [#271](https://github.com/galacean/effects-runtime/pull/271) [#283](https://github.com/galacean/effects-runtime/pull/283) [#285](https://github.com/galacean/effects-runtime/pull/285) [#286](https://github.com/galacean/effects-runtime/pull/286) [#287](https://github.com/galacean/effects-runtime/pull/287) [#295](https://github.com/galacean/effects-runtime/pull/295) [#302](https://github.com/galacean/effects-runtime/pull/302) [#307](https://github.com/galacean/effects-runtime/pull/307) [#304](https://github.com/galacean/effects-runtime/pull/304) [#308](https://github.com/galacean/effects-runtime/pull/308) [#311](https://github.com/galacean/effects-runtime/pull/311) [#330](https://github.com/galacean/effects-runtime/pull/330) [#334](https://github.com/galacean/effects-runtime/pull/334) [#335](https://github.com/galacean/effects-runtime/pull/335) [#338](https://github.com/galacean/effects-runtime/pull/338) [#351](https://github.com/galacean/effects-runtime/pull/351) [#353](https://github.com/galacean/effects-runtime/pull/353) [#354](https://github.com/galacean/effects-runtime/pull/354) [#349](https://github.com/galacean/effects-runtime/pull/349) [#355](https://github.com/galacean/effects-runtime/pull/355) [#358](https://github.com/galacean/effects-runtime/pull/358) [#359](https://github.com/galacean/effects-runtime/pull/359) [#365](https://github.com/galacean/effects-runtime/pull/365) [#366](https://github.com/galacean/effects-runtime/pull/366) [#368](https://github.com/galacean/effects-runtime/pull/368) [#369](https://github.com/galacean/effects-runtime/pull/369) [#372](https://github.com/galacean/effects-runtime/pull/372) [#375](https://github.com/galacean/effects-runtime/pull/375) [#377](https://github.com/galacean/effects-runtime/pull/377) [#378](https://github.com/galacean/effects-runtime/pull/378) [#379](https://github.com/galacean/effects-runtime/pull/379) [#387](https://github.com/galacean/effects-runtime/pull/387) [#390](https://github.com/galacean/effects-runtime/pull/390) [#395](https://github.com/galacean/effects-runtime/pull/395) [#401](https://github.com/galacean/effects-runtime/pull/401) [#402](https://github.com/galacean/effects-runtime/pull/402) [#403](https://github.com/galacean/effects-runtime/pull/403) [#410](https://github.com/galacean/effects-runtime/pull/410) [#412](https://github.com/galacean/effects-runtime/pull/412) [#413](https://github.com/galacean/effects-runtime/pull/413) [#414](https://github.com/galacean/effects-runtime/pull/414) [#415](https://github.com/galacean/effects-runtime/pull/415) [#416](https://github.com/galacean/effects-runtime/pull/416) [#417](https://github.com/galacean/effects-runtime/pull/417) [#420](https://github.com/galacean/effects-runtime/pull/420) [#421](https://github.com/galacean/effects-runtime/pull/421) [#423](https://github.com/galacean/effects-runtime/pull/423) [#426](https://github.com/galacean/effects-runtime/pull/426) [#428](https://github.com/galacean/effects-runtime/pull/428) [#439](https://github.com/galacean/effects-runtime/pull/439) [#445](https://github.com/galacean/effects-runtime/pull/445) [#453](https://github.com/galacean/effects-runtime/pull/453) [#457](https://github.com/galacean/effects-runtime/pull/457) [#464](https://github.com/galacean/effects-runtime/pull/464) [#459](https://github.com/galacean/effects-runtime/pull/459) [#465](https://github.com/galacean/effects-runtime/pull/465) [#468](https://github.com/galacean/effects-runtime/pull/468) [#474](https://github.com/galacean/effects-runtime/pull/474) [#477](https://github.com/galacean/effects-runtime/pull/477) [#478](https://github.com/galacean/effects-runtime/pull/478) [#479](https://github.com/galacean/effects-runtime/pull/479) [#485](https://github.com/galacean/effects-runtime/pull/485) [#487](https://github.com/galacean/effects-runtime/pull/487) [#486](https://github.com/galacean/effects-runtime/pull/486) [#490](https://github.com/galacean/effects-runtime/pull/490) [#492](https://github.com/galacean/effects-runtime/pull/492) [#493](https://github.com/galacean/effects-runtime/pull/493) [#494](https://github.com/galacean/effects-runtime/pull/494) [#496](https://github.com/galacean/effects-runtime/pull/496) [#497](https://github.com/galacean/effects-runtime/pull/497) [#498](https://github.com/galacean/effects-runtime/pull/498) [#501](https://github.com/galacean/effects-runtime/pull/501) [#506](https://github.com/galacean/effects-runtime/pull/506) [#508](https://github.com/galacean/effects-runtime/pull/508) [#509](https://github.com/galacean/effects-runtime/pull/509) [#511](https://github.com/galacean/effects-runtime/pull/511) [#512](https://github.com/galacean/effects-runtime/pull/512) [#519](https://github.com/galacean/effects-runtime/pull/519) [#517](https://github.com/galacean/effects-runtime/pull/517) [#437](https://github.com/galacean/effects-runtime/pull/437) [#495](https://github.com/galacean/effects-runtime/pull/495) [#525](https://github.com/galacean/effects-runtime/pull/525) [#526](https://github.com/galacean/effects-runtime/pull/526) [#528](https://github.com/galacean/effects-runtime/pull/528) [#531](https://github.com/galacean/effects-runtime/pull/531) [#532](https://github.com/galacean/effects-runtime/pull/532) [#536](https://github.com/galacean/effects-runtime/pull/536) [#538](https://github.com/galacean/effects-runtime/pull/538) [#542](https://github.com/galacean/effects-runtime/pull/542) [#543](https://github.com/galacean/effects-runtime/pull/543) [#545](https://github.com/galacean/effects-runtime/pull/545) [#546](https://github.com/galacean/effects-runtime/pull/546) [#547](https://github.com/galacean/effects-runtime/pull/547) [#549](https://github.com/galacean/effects-runtime/pull/549) [#548](https://github.com/galacean/effects-runtime/pull/548) [#551](https://github.com/galacean/effects-runtime/pull/551) [#552](https://github.com/galacean/effects-runtime/pull/552) [#558](https://github.com/galacean/effects-runtime/pull/558) [#559](https://github.com/galacean/effects-runtime/pull/559) [#556](https://github.com/galacean/effects-runtime/pull/556) [#560](https://github.com/galacean/effects-runtime/pull/560) [#553](https://github.com/galacean/effects-runtime/pull/553) [#565](https://github.com/galacean/effects-runtime/pull/565) [#562](https://github.com/galacean/effects-runtime/pull/562) [#564](https://github.com/galacean/effects-runtime/pull/564) [#566](https://github.com/galacean/effects-runtime/pull/566) [#567](https://github.com/galacean/effects-runtime/pull/567) [#571](https://github.com/galacean/effects-runtime/pull/571) [#573](https://github.com/galacean/effects-runtime/pull/573) @yiiqii @RGCHN @wumaolinmaoan @Sruimeng @liuxi150
  - Feat: add EffectComponent hit test. [#165](https://github.com/galacean/effects-runtime/pull/165) @wumaolinmaoan
  - Feat: add effectsClass decorator. [#193](https://github.com/galacean/effects-runtime/pull/193) @wumaolinmaoan
  - Feat: support builtin object. [#300](https://github.com/galacean/effects-runtime/pull/300) @wumaolinmaoan
  - Feat: material texture property. [#294](https://github.com/galacean/effects-runtime/pull/294) @wumaolinmaoan
  - Feat: sprite component api and composition api. [#306](https://github.com/galacean/effects-runtime/pull/306) @Sruimeng
  - Feat: add image asset. [#331](https://github.com/galacean/effects-runtime/pull/331) @wumaolinmaoan
  - Feat: add subMesh and animationClip. [#347](https://github.com/galacean/effects-runtime/pull/347) @wumaolinmaoan
  - Feat: add sub composition track. [#411](https://github.com/galacean/effects-runtime/pull/411) @wumaolinmaoan
  - Feat: add render order. [#418](https://github.com/galacean/effects-runtime/pull/418) @wumaolinmaoan
  - Feat: add miscs. [#427](https://github.com/galacean/effects-runtime/pull/427) @wumaolinmaoan
  - Feat: Modified the Spine data structure and loading parsing process. [#429](https://github.com/galacean/effects-runtime/pull/429) @RGCHN
  - Feat: Added camera FOV ratio. [#475](https://github.com/galacean/effects-runtime/pull/475) @wumaolinmaoan
  - Feat: Added frame comparison tests related to Canvas2D rendering. [#476](https://github.com/galacean/effects-runtime/pull/476) @Sruimeng
  - Feat: Added gizmo coordinate space. [#491](https://github.com/galacean/effects-runtime/pull/491) @wumaolinmaoan
  - Feat: Added geometry binary serialization. [#505](https://github.com/galacean/effects-runtime/pull/505) @wumaolinmaoan
  - Feat: Revamped ECS for Spine resources and maintained compatibility with old data. [#520](https://github.com/galacean/effects-runtime/pull/520) @RGCHN
  - Feat: Opened awake lifetime function. [#572](https://github.com/galacean/effects-runtime/pull/572) @wumaolinmaoan
- Refactor: update alipay downgrade plugin. [#202](https://github.com/galacean/effects-runtime/pull/202) @liuxi150
- Refactor: Removed filter-related code. [#297](https://github.com/galacean/effects-runtime/pull/297) @yiiqii
- Refactor: Removed dynamic text code and replaced it with text elements. [#301](https://github.com/galacean/effects-runtime/pull/301) @yiiqii
  - Chore: Removed checks for template v2 and improved related unit tests for data templates. [#303](https://github.com/galacean/effects-runtime/pull/303) @yiiqii
- Refactor: Migrated fallback code and improved related types. [#332](https://github.com/galacean/effects-runtime/pull/332) @yiiqii
- Refactor: Extracted TextComponentBase for use by engine-effects. [#454](https://github.com/galacean/effects-runtime/pull/454) @yiiqii
- Refactor: Event system. [#488](https://github.com/galacean/effects-runtime/pull/488) @Sruimeng
  - Test: Added player-related event tests. [#555](https://github.com/galacean/effects-runtime/pull/555) @Sruimeng
  - Chore: Added player update demo. [#563](https://github.com/galacean/effects-runtime/pull/563) @yiiqii
  - Refactor: Narrowed the application scope of events. [#569](https://github.com/galacean/effects-runtime/pull/569) @Sruimeng
- Feat: add trail scene for custom material testing. [#64](https://github.com/galacean/effects-runtime/pull/64) @wumaolinmaoan
- Feat: demo add custom material selection menu. [#83](https://github.com/galacean/effects-runtime/pull/83) @wumaolinmaoan
- Feat: add geometry normals support. [#201](https://github.com/galacean/effects-runtime/pull/201) @wumaolinmaoan
- Feat: material asset texture property add offset and scale. [#231](https://github.com/galacean/effects-runtime/pull/231) @wumaolinmaoan
- Feat: add vignette effect. [#284](https://github.com/galacean/effects-runtime/pull/284) @wumaolinmaoan
- Feat: add Composition/VFXItem setPositionByPixel API. [#357](https://github.com/galacean/effects-runtime/pull/357) @Sruimeng
- Feat: Removed the Player initialization parameter gl, which is no longer supported. [#376](https://github.com/galacean/effects-runtime/pull/376) @yiiqii
  - chore: Unified the default Texture creation method.
- Feat: Added export for textLayout and textStyle. [#424](https://github.com/galacean/effects-runtime/pull/424) @Sruimeng
- Feat: Updated the pre-player version for the inspire example. [#425](https://github.com/galacean/effects-runtime/pull/425) @yiiqii
- Feat: add postprocess volume. [#510](https://github.com/galacean/effects-runtime/pull/510) @wumaolinmaoan
  - Perf: opt post process. [#524](https://github.com/galacean/effects-runtime/pull/524) @wumaolinmaoan
- Feat: add new downgrade plugin and refactor Alipay downgrade plugin. [#513](https://github.com/galacean/effects-runtime/pull/513) @liuxi150
- Feat: Support loading of images in avif format. [#534](https://github.com/galacean/effects-runtime/pull/534) @yiiqii
- Feat: Added performance monitoring plugin. [#544](https://github.com/galacean/effects-runtime/pull/544) @Sruimeng
- Feat: Removed the getPointPosition method from the particle mesh and added the getPointPositionByIndex method to the particleSystem. [#554](https://github.com/galacean/effects-runtime/pull/554) @RGCHN
- Feat: Add shader factory for shader code preprocessing. [#557](https://github.com/galacean/effects-runtime/pull/557) @liuxi150
- Build: Use swc plugin for generation. [#240](https://github.com/galacean/effects-runtime/pull/240) @yiiqii
  - Compilation speed increased, overall improvement of 6 times (170s => 27s)
  - helper/assets will no longer be packaged
  - Fix(build): Fixed swc local link error. [#268](https://github.com/galacean/effects-runtime/pull/268) @yiiqii
  - Build: Core output uses es5, with some code optimization. [#444](https://github.com/galacean/effects-runtime/pull/444) @yiiqii
- Build: Fixed Windows command line problem. [#350](https://github.com/galacean/effects-runtime/pull/350) @liuxi150
- Build: Standardized GLSL import method to include and optimized some GLSL. [#430](https://github.com/galacean/effects-runtime/pull/430) @yiiqii
- Build: Support for Douyin mini-programs. [#521](https://github.com/galacean/effects-runtime/pull/521) @yiiqii
- Chore: Code consolidation and normalization. [#341](https://github.com/galacean/effects-runtime/pull/341) @yiiqii
  - chore: Organize player file code
  - style: Standardize spelling of framebuffer and renderbuffer
  - refactor: Deprecated the handleEnd callback and replaced it with onEnd
  - chore: Removed the deprecated forEach method
- Chore: Unified GLType types. [#389](https://github.com/galacean/effects-runtime/pull/389) @yiiqii
- Chore: Added error messages for inconsistent plugin versions. [#404](https://github.com/galacean/effects-runtime/pull/404) @yiiqii
- Chore: Added rendering level examples and removed renderLevel from composition. [#419](https://github.com/galacean/effects-runtime/pull/419) @yiiqii
- Chore: Optimized player version retrieval logic for plugin version comparison. [#433](https://github.com/galacean/effects-runtime/pull/433) @yiiqii
- Chore: Exposed certain properties and methods of composition. [#436](https://github.com/galacean/effects-runtime/pull/436) @yiiqii
- Chore: Standardized and optimized error messages. [#438](https://github.com/galacean/effects-runtime/pull/438) @yiiqii


## 1.6.6

`2024-08-02`

- Fix: Resolve the timing issue of textMesh destruction in extreme cases. [#535](https://github.com/galacean/effects-runtime/pull/535) @Sruimeng

## 1.6.5

`2024-07-26`

- Fix: Added a size conversion function for Spine elements under the new and old scaling rules to ensure compatibility with older versions. [#522](https://github.com/galacean/effects-runtime/pull/522) @RGCHN

## 1.6.4

`2024-07-19`

- Fix: Fixed support for WeChat mini-program spine and model plugins. [#507](https://github.com/galacean/effects-runtime/pull/507) @Sruimeng

## 1.6.3

`2024-07-12`

- Fix: Ensure Spine plugin scaling is compatible with camera horizontal cropping. [#500](https://github.com/galacean/effects-runtime/pull/500) @RGCHN

## 1.6.2

`2024-07-08`

- Fix: Fixed the issue where text setting fails when the variable is a number. [#480](https://github.com/galacean/effects-runtime/pull/480) @Sruimeng
- Fix: Fixed the pixel coordinate conversion error when the camera is not at the origin. [#481](https://github.com/galacean/effects-runtime/pull/481) @RGCHN

## 1.6.1

`2024-07-02`

- Fix: Fixed the text layout issue caused by fontSize. [#469](https://github.com/galacean/effects-runtime/pull/469) @Sruimeng

## 1.6.0

`2024-06-28`

- Feat: Add control parameters for interactive elements. [#443](https://github.com/galacean/effects-runtime/pull/443) @RGCHN
- Feat: Add segment duration during loading. [#442](https://github.com/galacean/effects-runtime/pull/442) @Sruimeng
- Feat: Add interfaces for Composition and Spine elements. [#432](https://github.com/galacean/effects-runtime/pull/432) @RGCHN
- Build: Add alpha/beta release commands. [#434](https://github.com/galacean/effects-runtime/pull/434) @yiiqii
- Fix: Fix the vertical alignment issue with multi-line text. [#455](https://github.com/galacean/effects-runtime/pull/455) [#456](https://github.com/galacean/effects-runtime/pull/456) @Sruimeng
- Fix: transparent object sort problem. [#458](https://github.com/galacean/effects-runtime/pull/458) @liuxi150

## 1.5.2

`2024-06-21`

- Fix: base color index problem. [#441](https://github.com/galacean/effects-runtime/pull/441) @liuxi150

## 1.5.1

`2024-06-05`

- Fix: Added a toggle to enable or disable the listening for the WebGL Context Lost event on the window. [#405](https://github.com/galacean/effects-runtime/pull/405) @liuxi150
- Chore: Modify the resizeRule type. [#407](https://github.com/galacean/effects-runtime/pull/407) @RGCHN

## 1.5.0

`2024-06-03`

- Feat: Added compatibility and packaging for Alipay Mini Program. [#370](https://github.com/galacean/effects-runtime/pull/370) @RGCHN
  - Feat: Downgraded plugin support for mini programs. [#385](https://github.com/galacean/effects-runtime/pull/385) @RGCHN
  - Build: Added Alipay Mini Program packaging configuration. [#388](https://github.com/galacean/effects-runtime/pull/388) @RGCHN
- Feat: Spine upgrade and modification of scaling rules. [#367](https://github.com/galacean/effects-runtime/pull/367) @RGCHN
- Fix: Removed the triggering of webglcontextlost event upon player destruction. [#371](https://github.com/galacean/effects-runtime/pull/371) @RGCHN
- Test: fix frame compare. [#386](https://github.com/galacean/effects-runtime/pull/386) @liuxi150

## 1.4.5

`2024-05-29`

- Fix: Added error catching during the rendering process. [#380](https://github.com/galacean/effects-runtime/pull/380) @Sruimeng

## 1.4.4

`2024-05-17`

- Fix: Fixed an issue with fontFamily parsing errors on iOS11/12.
 [#356](https://github.com/galacean/effects-runtime/pull/356) [#361](https://github.com/galacean/effects-runtime/pull/361) @Sruimeng @yiiqii
- Fix: Added compatibility for Spine products that do not have a default skin.
 [#352](https://github.com/galacean/effects-runtime/pull/352) @RGCHN

## 1.4.3

`2024-05-14`

- Fix: 3d editor problem. [#344](https://github.com/galacean/effects-runtime/pull/344) @liuxi150

## 1.4.2

`2024-05-10`

- Feat: Gyroscope changes are based on the user's initial angle. [#323](https://github.com/galacean/effects-runtime/pull/323) @RGCHN


## 1.4.1

`2024-05-06`

- Fix: Changed all calculations returning from BEZIER_CURVE_PATH to Vector3. [#326](https://github.com/galacean/effects-runtime/pull/326) @RGCHN

## 1.4.0

`2024-04-28`

- Feat: Added support for Bezier velocity and path curve processing. [#288](https://github.com/galacean/effects-runtime/pull/288) @RGCHN
- Fix: Fixed issues with Bezier integration and occasional stuttering of some particles. [#305](https://github.com/galacean/effects-runtime/pull/305) @RGCHN
- Test: Updated unit tests related to curves. [#318](https://github.com/galacean/effects-runtime/pull/318) @RGCHN

## 1.3.2

`2024-04-26`

- Fix: Fixed a rendering order issue when multiple references to the same pre-composition element were made. [#312](https://github.com/galacean/effects-runtime/pull/312) @RGCHN
- Fix: Addressed the issue where pre-composition elements were not created at initialization. [#309](https://github.com/galacean/effects-runtime/pull/309) @RGCHN
- Fix: Resolved the issue where pre-composition scaling settings were not taking effect. [#296](https://github.com/galacean/effects-runtime/pull/296) @RGCHN

## 1.3.1

`2024-04-19`

- Fix: image template variables is images. [#282](https://github.com/galacean/effects-runtime/pull/282) @Sruimeng

## 1.3.0

`2024-04-16`

- Feat: Added gyroscope support for changing the rotation angle of elements. [#259](https://github.com/galacean/effects-runtime/pull/259) @RGCHN
- Feat: video template. [#224](https://github.com/galacean/effects-runtime/pull/224) @Sruimeng

## 1.2.6

`2024-04-12`

- Fix: Resolved an issue with layer size inheritance caused by the update order. [#256](https://github.com/galacean/effects-runtime/pull/256) @RGCHN

## 1.2.5

`2024-04-09`

- Fix: Fixed the issue where the message element did not trigger the end event when reused. [#247](https://github.com/galacean/effects-runtime/pull/247) @RGCHN

## 1.2.4

`2024-04-08`

- Fix: Fixed the issue of unisolated assetManager parameters.[#242](https://github.com/galacean/effects-runtime/pull/242) @RGCHN
- Fix: Fixed the file path issue with fonts and bins.
[#226](https://github.com/galacean/effects-runtime/pull/226) @RGCHN
- Fix: Fixed the error in pixel to world coordinate conversion. [#233](https://github.com/galacean/effects-runtime/pull/233) @RGCHN
- Fix: miniprogram canvas type. [#230](https://github.com/galacean/effects-runtime/pull/230) @Sruimeng

## 1.2.3

`2024-03-22`

- Fix: Compatibility with data template text modification method. [#214](https://github.com/galacean/effects-runtime/pull/214) @Sruimeng

## 1.2.2

`2024-03-15`

- Fix: Fixed the type inference issue in `loadScene`. [#206](https://github.com/galacean/effects-runtime/pull/206) @RGCHN
- Fix: Fixed the flickering issue when switching spine animations. [#200](https://github.com/galacean/effects-runtime/pull/200) @RGCHN
- Fix: Text line height bug with setFontSize. [#199](https://github.com/galacean/effects-runtime/pull/199) @Sruimeng
- Test: Fix memory cases. [#190](https://github.com/galacean/effects-runtime/pull/190) @liuxi150

## 1.2.1

`2024-03-01`

- Fix: Fixed the issue of incorrect Spine version information retrieval caused by `Arraybuffer`. [#179](https://github.com/galacean/effects-runtime/pull/179) @RGCHN
- Fix: Added type assertion for `isString` util function. [#171](https://github.com/galacean/effects-runtime/pull/171) @zheeeng
- Fix: Added error handling for functions in `loadScene`. [#164](https://github.com/galacean/effects-runtime/pull/164) @RGCHN
- Fix: Fixed the problem of `AssetManager` timers not being cancelled in a timely manner. [#159](https://github.com/galacean/effects-runtime/pull/159) @RGCHN

## 1.2.0

`2024-01-30`

- Feat: Import spine-core by npm package instead of copy code. [#59](https://github.com/galacean/effects-runtime/pull/59) @RGCHN
  - Feat: Added polyfill for TextDecoder. [#125](https://github.com/galacean/effects-runtime/pull/125) @RGCHN
  - Feat: Added error message for incompatible Spine versions. [#127](https://github.com/galacean/effects-runtime/pull/127) @RGCHN
  - Fix: Fixed frame comparison and version warning issues in Spine. [#154](https://github.com/galacean/effects-runtime/pull/154) @RGCHN
- Refactor: Changed handleEnd to onEnd and added comments. [#92](https://github.com/galacean/effects-runtime/pull/92) @RGCHN
- Refactor: Refactored logging function by implementing a separate function. [#150](https://github.com/galacean/effects-runtime/pull/150) @RGCHN
- Fix(build): Fixed the issue of spine-core not being compiled. [#128](https://github.com/galacean/effects-runtime/pull/128) @yiiqii
- Perf: remove polyfill, add compat lint rules. [#126](https://github.com/galacean/effects-runtime/pull/126) @yiiqii
  - chore: replace Object.values with Object.keys
  - chore: update specification for remove Object.entries as it is not supported on low-end devices
  - build: add eslint plugin compat for auto check browser compatibility

## 1.1.8

`2024-01-26`

- Fix: windows shader compile problem and update case test player version. [#141](https://github.com/galacean/effects-runtime/pull/141) @liuxi150
- Fix: Fixed memory leak in Spine elements during composition replay. [#116](https://github.com/galacean/effects-runtime/pull/116) @RGCHN
- Fix: Removed unnecessary WebGL version mismatch warning. [#115](https://github.com/galacean/effects-runtime/pull/115) @liuxi150
- Test: Fixed pre-composition order unit test. [#140](https://github.com/galacean/effects-runtime/pull/140) @RGCHN
- Style: Optimized error messages for image loading. [#143](https://github.com/galacean/effects-runtime/pull/143) @RGCHN

## 1.1.7

`2024-01-22`

- Fix: Fixed rendering order issue in pre-composition. [#132](https://github.com/galacean/effects-runtime/pull/132) @RGCHN

## 1.1.6

`2024-01-16`

- Fix: 3d resize problem. [#118](https://github.com/galacean/effects-runtime/pull/118) @liuxi150

## 1.1.5

`2024-01-12`

- Fix: Handling for editor errors. [#107](https://github.com/galacean/effects-runtime/pull/107) @RGCHN
- Perf: Optimize composition time forward logic. [#106](https://github.com/galacean/effects-runtime/pull/106) @RGCHN
- Fix: Particles couldn't be clicked during replay. [#105](https://github.com/galacean/effects-runtime/pull/105) @RGCHN
- Fix(demo): iOS postMessage targetOrigin is required. [#104](https://github.com/galacean/effects-runtime/pull/104) @yiiqii

## 1.1.4

`2024-01-05`

- Fix: Screen not cleared after composition destruction. [#91](https://github.com/galacean/effects-runtime/pull/91) @RGCHN
- Fix: Issue with data template not updating correctly during repeated loads. [#89](https://github.com/galacean/effects-runtime/pull/89) @RGCHN
- Fix: Batch problem with spine vertices exceeding the limit. [#86](https://github.com/galacean/effects-runtime/pull/86) @RGCHN
- Fix: Issue with particle and camera follow movement. [#85](https://github.com/galacean/effects-runtime/pull/85) @RGCHN
- Fix: Spine elements not disappearing as expected when configured as reusable. [#84](https://github.com/galacean/effects-runtime/pull/84) @RGCHN
- Fix: Rendering error caused by missing mesh in spine's first frame. [#82](https://github.com/galacean/effects-runtime/pull/82) @RGCHN
- Perf: Optimized logic for image updates during multiple loads. [#96](https://github.com/galacean/effects-runtime/pull/96) @RGCHN
- Chore: add Github issue template. [#87](https://github.com/galacean/effects-runtime/pull/87) @zheeeng

## 1.1.3

`2023-12-22`

- Fix: Fix the frame drop problem caused by ticker. [#65](https://github.com/galacean/effects-runtime/pull/65) @wumaolinmaoan
- Fix: Texture retrieval and action setting issue for Spine. [#63](https://github.com/galacean/effects-runtime/pull/63) @RGCHN
- Fix: Multi-layer mask penetration issue. [#60](https://github.com/galacean/effects-runtime/pull/60) @RGCHN
- Fix: Gizmo rendering problem. [#58](https://github.com/galacean/effects-runtime/pull/58) @liuxi150
- Fix: Render sprite incorrectly when config reusable caused by diff algorithm. [#45](https://github.com/galacean/effects-runtime/pull/45) @RGCHN
- Fix: Typo and refactor code style. [#24](https://github.com/galacean/effects-runtime/pull/24) @zheeeng
- Perf: Add JSON.stringify to show load error message. [#42](https://github.com/galacean/effects-runtime/pull/42) @RGCHN
- Chore: Update math library version. [#61](https://github.com/galacean/effects-runtime/pull/61) @liuxi150

## 1.1.2

`2023-12-19`

- Fix: Render bugs caused by diff algorithm and pre-comp. [#53](https://github.com/galacean/effects-runtime/pull/53) @RGCHN

## 1.1.1

`2023-12-14`

- Fix: Error about delay and disappear in pre-comp item. [#38](https://github.com/galacean/effects-runtime/pull/38) @RGCHN

## 1.1.0

`2023-12-11`

- Feat: Added support for direct parsing and playback of pre-compositions, and unified math library. [#3cd9c82](https://github.com/galacean/effects-runtime/commit/3cd9c8265013407f4aa9b52fe0c838e7ffecb66d)
- Fix: Solve pre composition problem in 3D plugin. [#27](https://github.com/galacean/effects-runtime/pull/27) @liuxi150
- Fix: Errors about visible and transform when setting. [#25](https://github.com/galacean/effects-runtime/pull/25) @RGCHN
- Fix: HitTest bug in pre-composition. [#9](https://github.com/galacean/effects-runtime/pull/9) @RGCHN
- Fix: Resolved dragging issue. [#8](https://github.com/galacean/effects-runtime/pull/8) @liuxi150
- Fix: Add id and transform setting from pre-composition item. [#5](https://github.com/galacean/effects-runtime/pull/5) @RGCHN
- Chore: Auto tigger bot review for specific branches. [#23](https://github.com/galacean/effects-runtime/pull/23) @zheeeng
- Test: Fix plugin unit test. [#28](https://github.com/galacean/effects-runtime/pull/28) @liuxi150
- Test: Fix unit and case test problems. [#26](https://github.com/galacean/effects-runtime/pull/26) @liuxi150
- Build: Support CHANGELOG generation script. [#4](https://github.com/galacean/effects-runtime/pull/4) @yiiqii
- Build: Add vite legacy polyfill. [#29](https://github.com/galacean/effects-runtime/pull/29) @yiiqii

## 1.0.1

`2023-12-04`

- Feat: Add name suggestion after player dispose. [#6](https://github.com/galacean/effects-runtime/pull/6) @RGCHN
- Fix: Plugin error message optimization. [#10](https://github.com/galacean/effects-runtime/pull/10) @liuxi150
- Fix: setRotation does not work after rotate in transform. [#11](https://github.com/galacean/effects-runtime/pull/11) @RGCHN
- Chore: Add dependabot. [#14](https://github.com/galacean/effects-runtime/pull/14) @zheeeng
- Chore: Add top language and license badge for README.md. [#13](https://github.com/galacean/effects-runtime/pull/13) @zheeeng

## 1.0.0

`2023-11-21`

init
