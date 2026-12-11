/* The app's live state: tasks and storage (S), each person's state (A), and the stage (the 3D office, or its stand-in). */
import { BRAIN0, BRAIN_FIELDS } from './team/knowledge.js';
import { TEAM, YOU } from './team/team.js';

const S = {
  ready: null,
  db: null,
  uid: null,
  brain: { ...BRAIN0 },
  brainRead: false,
  notes: {},
  notesRead: false,
  growth: {}, // each person's experience, level and lessons (team/growth.js, agents/growth.js)
  growthRead: false,
  history: [],
  histRead: false,
  run: null,
  shown: null,
  off: '',
  tab: 'office',
  view: 'list',
  sel: null,
};
const A = Object.fromEntries([...TEAM, YOU].map(t => [t.id, { st: 'idle', note: '', prog: null, tail: '' }]));
const brainText = () =>
  BRAIN_FIELDS.map(([k, label]) => `[${label}]\n${(S.brain[k] || '').trim().slice(0, 12000) || '(chưa có dữ liệu)'}`).join(
    '\n\n',
  );
// the 3D office (stage/index.js), or a stand-in that only explains why there is none (stage/stub.js)
let Stage = null;
const setStage = s => {
  Stage = s;
};
const working = st => st === 'work' || st === 'plan' || st === 'review';

export { A, S, Stage, brainText, setStage, working };
