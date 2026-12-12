import {expect,it} from "vitest";
import {detectBoard,starterBoards} from "./boards";
it("parses supported boards without contacting the provider",()=>{
  for(const [,url] of starterBoards) expect(detectBoard(url)).not.toBeNull();
  expect(detectBoard("https://jobs.eu.lever.co/example/job-id")).toEqual({provider:"lever",region:"eu",slug:"example"});
  expect(detectBoard("https://jobs.lever.co.example.com/acme")).toBeNull();
  expect(detectBoard("https://jobs.lever.co/")).toBeNull();
});
