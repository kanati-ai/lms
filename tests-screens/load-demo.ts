// Fills a demo site's database with made-up demonstration data (100 learners at every stage).
// Replaces everything in that database. Usage: DEMO_DATABASE_URL=... npm run demo:load
import { seedDemo } from "./demo";

const r = await seedDemo(Number(process.env.DEMO_LEARNERS ?? 100));
console.log(`Demo data loaded: ${r.learners} learners, ${r.courses} courses.`);
