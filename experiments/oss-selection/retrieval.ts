// Isolated retrieval probe. Install the pinned packages next to this file in a scratch directory.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import MiniSearch from "minisearch";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "wiki-lookup-")));
try {
  process.env.HOME = scratch;
  process.env.OPENWIKI_TELEMETRY_DISABLED = "1";
  const moduleURL = new URL('./node_modules/openwiki/dist/retrieval/wiki.js',import.meta.url);
  const {searchWiki}: {searchWiki:(root:string,opts:{query:string})=>Promise<{results:{ref:string[]}[]}>}
    = await import(moduleURL.href);
  const root = join(scratch, "sandbox");
  mkdirSync(join(root, "openwiki"), {recursive: true});
  const fixtures = [
    ["create", "表单约束", "新增就诊时日期必填，使用 visitSchema。", "新增就诊 日期 必填 就诊日期 Add Visit"],
    ["edit", "历史记录", "编辑就诊时日期必填，使用 visitSchema。", "编辑就诊 日期 必填 就诊日期 Edit Visit"],
    ["find", "查找主人", "在主人列表按姓氏搜索。", "主人 搜索 姓氏 Find Owner"],
  ];
  const queries = ["visitSchema", "新增就诊时日期必填", "新增就诊", "日期", "日期必填", "就诊日期", "新增就诊时日期可以为空吗", "新增住院"];
  const seg = new Intl.Segmenter("zh", {granularity: "word"});
  const split = (s:string) => Array.from(seg.segment(s)).filter(x => x.isWordLike).map(x => x.segment);
  type Scores=Record<string,{openwiki:string[];miniOr:string[];miniAnd:string[]}>;
  const output:Record<string,Scores> = {};
  for (const aliases of [false, true]) {
    const index = new MiniSearch({fields: ["text"], tokenize: split});
    for (const [id, header, content, tags] of fixtures) {
      const text = "## " + header + "\n\n" + content + (aliases ? "\n\n检索词：" + tags : "") + "\n";
      writeFileSync(join(root, "openwiki", id + ".md"), text);
      index.add({id, text});
    }
    const rows:Scores = {};
    for (const query of queries) {
      const result = await searchWiki(root, {query});
      rows[query] = {
        openwiki: result.results.map(r => r.ref[0].split("/").at(-1)!.split(".md")[0]),
        miniOr: index.search(query, {combineWith:"OR"}).map(x => x.id),
        miniAnd: index.search(query, {combineWith:"AND"}).map(x => x.id)
      };
    }
    output[aliases ? "aliases" : "plain"] = rows;
  }
  console.log(JSON.stringify({node:process.version, icu:process.versions.icu, output}, null, 2));
} finally {
  rmSync(scratch, {recursive:true, force:true});
}
