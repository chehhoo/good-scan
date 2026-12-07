// True when the app is opened with ?practice=1. Practice mode has its own local
// database and never talks to good-api.
export const PRACTICE_MODE =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('practice') === '1'
