/* Motion review scenarios (QA/motion-roadmap tests and the in-room motion
   debug overlay). Pure data: each scenario names the layout, a label and how
   to pick its subject from a ready runtime. */
export const MOTION_SCENARIOS = {
  'startup-sofa': {
    identity: 'startup', dept: 'all', label: 'Startup Office · green sofa · sitter + passer + player',
    pick: (rt) => rt.list.find(c => !c.isPlayer && c.seat && ['armchair', 'sofa'].includes(c.seat.kind)) ||
      rt.list.find(c => !c.isPlayer && c.seat && c.seat.kind !== 'deskTask') || rt.list.find(c => !c.isPlayer)
  },
  'product-desk': {
    identity: 'startup', dept: 'product', label: 'Product · desk · keyboard, hands and screen',
    pick: (rt) => rt.list.find(c => !c.isPlayer && c.workstation && c.seat) ||
      rt.list.find(c => !c.isPlayer && c.seat) || rt.list.find(c => !c.isPlayer)
  },
  'corridor-pass': {
    identity: 'startup', dept: 'all', label: 'Startup corridor · walker passing the player',
    pick: (rt) => rt.list.find(c => !c.isPlayer && c.role === 'walker') ||
      rt.list.find(c => !c.isPlayer && !c.seat) || rt.list.find(c => !c.isPlayer)
  }
};
