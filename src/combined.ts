// Combined entrypoint for deployment targets that bill per background-worker
// process (Render, Heroku, etc.). Runs the probe worker and the scheduler
// tick in a single process to avoid paying for two idle workers - each file
// is still a fully independent module for local dev (npm run dev:worker /
// dev:scheduler), this just co-locates both at runtime when that's cheaper.
import './worker';
import './scheduler';
