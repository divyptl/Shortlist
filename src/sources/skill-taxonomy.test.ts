import { describe, expect, it } from "vitest";
import { canonicalSkill, extractRequirements } from "./skill-taxonomy";

describe("skill taxonomy", () => {
  it("extracts deterministic canonical requirements from plain job text", () => {
    expect(extractRequirements("We need React, Node.js, and PostgreSQL experience. Ignore JavaScript in the footer.")).toEqual([
      "JavaScript", "Node.js", "PostgreSQL", "React",
    ]);
  });

  it("uses aliases and keeps C, C++ and C# distinct", () => {
    const found = extractRequirements("Use C++, C#, and ReactJS. Familiarity with JavaScript is helpful.");
    expect(found).toContain("C++");
    expect(found).toContain("C#");
    expect(found).toContain("React");
    expect(found).toContain("JavaScript");
    expect(found).not.toContain("C");
    expect(canonicalSkill("JS")).toBe("JavaScript");
    expect(canonicalSkill("ReactJS")).toBe("React");
  });

  it("reads everyday words as skills only where they name one", () => {
    for (const text of ["Graduating Spring 2028, with JavaScript", "opportunity to excel", "$57/hr, or write to hr@example.com", "a $5.8B valuation", "Series C funding, R&D; and a C-suite",
      "<li>Go the extra mile</li>", "Grow as you go", "holidays that help you rest", "lean on your team", "each user segment"]) {
      expect(extractRequirements(text).filter(skill => skill !== "JavaScript"), text).toEqual([]);
    }
    expect(extractRequirements("Java and Spring")).toEqual(["Java", "Spring"]);
    expect(extractRequirements("Fluent in C/C++, Go or R; Excel skills; RESTful APIs")).toEqual(["C", "C++", "Excel", "Go", "R", "REST"]);
    expect(extractRequirements("Python\nC\nGo")).toEqual(["C", "Go", "Python"]);
  });

  it("counts business words only where the posting asks for them", () => {
    const about = "Acme runs global operations in 40 countries and our recruiting team moves fast. ".repeat(4);
    expect(extractRequirements(about)).toEqual([]);
    expect(extractRequirements(about + "You have experience in supply chain and logistics.")).toEqual(["Logistics", "Supply chain"]);
  });

  it("knows hardware and embedded skills", () => {
    expect(extractRequirements("Verilog or VHDL, RTL, firmware for microcontrollers over I2C/SPI, Arduino, Embedded C")).toEqual(
      ["Arduino", "C", "Embedded C", "Firmware", "I2C", "Microcontrollers", "RTL design", "SPI", "Verilog", "VHDL"]);
  });
});
