// supabase/questions.sql を src/data/trivia.json から作り直す。
//   npm run questions:sql
import { readFileSync, writeFileSync } from "node:fs";
import { buildQuestionsSql } from "../src/lib/questions-sql.ts";

const root = new URL("..", import.meta.url);
const cards = JSON.parse(readFileSync(new URL("src/data/trivia.json", root), "utf8"));
writeFileSync(new URL("supabase/questions.sql", root), buildQuestionsSql(cards));
console.log(`supabase/questions.sql を作りました（${cards.length}問）`);
