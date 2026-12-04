"use client";

import { useState } from "react";
import { convertDecToBin32, type BinConversion } from "@/lib/dec2sp";
import { roundValue, type PrecisionUnit, type RoundingResult } from "@/lib/rounding";

const tabs = [
  { id: "conversion", label: "Convert" },
  { id: "rounding", label: "Rounding" },
  { id: "arithmetic", label: "Arithmetic" },
] as const;

type TabId = (typeof tabs)[number]["id"];
type ArithmeticOperation = "Addition" | "Multiplication";
type RoundingInputFormat = "Decimal value" | "Binary32 bit pattern";
type OperandFormat = "Decimal value" | "IEEE-754 hex";

const roundingModes = [
  "Round to nearest, ties to even",
  "Round toward zero",
  "Round toward positive infinity",
  "Round toward negative infinity",
] as const;

export default function Home() {
  const [activeTab, setActiveTab] = useState<TabId>("conversion");
  const [roundingInputFormat, setRoundingInputFormat] =
    useState<RoundingInputFormat>("Decimal value");
  const [arithmeticOperation, setArithmeticOperation] =
    useState<ArithmeticOperation>("Addition");
  const [firstOperandFormat, setFirstOperandFormat] =
    useState<OperandFormat>("Decimal value");
  const [secondOperandFormat, setSecondOperandFormat] =
    useState<OperandFormat>("Decimal value");
  const [decimalInput, setDecimalInput] = 
    useState("");
  const [conversionResult, setConversionResult] =
    useState<BinConversion | null>(null);
  const [conversionError, setConversionError] = 
    useState<string | null>(null);
  const [roundingInput, setRoundingInput] = 
    useState("");
  const [roundingPrecision, setRoundingPrecision] = 
    useState("");
  const [precisionUnit, setPrecisionUnit] =
    useState<PrecisionUnit>("Decimal digits");
  const [roundingResult, setRoundingResult] =
    useState<RoundingResult | null>(null);

  function handleConvert() {
    const response = convertDecToBin32(decimalInput);
    if (response.ok) {
      setConversionResult(response.data);
      setConversionError(null);
    } else {
      setConversionResult(null);
      setConversionError(response.error);
    }
  }

  function handleRound() {
    setRoundingResult(roundValue(roundingInput, roundingInputFormat, roundingPrecision, precisionUnit),);
  }
  
  return (
    <main className="machine-page">
      <header className="page-heading">
        <h1>Binary 32-bit Floating-Point Machine</h1>
      </header>

      <div className="operation-tabs" role="tablist" aria-label="Operations">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`${tab.id}-tab`}
            className={
              activeTab === tab.id ? "operation-tab is-active" : "operation-tab"
            }
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            aria-controls={`${tab.id}-panel`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <section
        id="conversion-panel"
        className="operation-panel"
        role="tabpanel"
        aria-labelledby="conversion-tab"
        hidden={activeTab !== "conversion"}
      >
        <div className="panel-heading">
          <h2>Convert a decimal number</h2>
        </div>

        <div className="operation-form operation-form--conversion">
          <label className="field">
            <span>Decimal representation</span>
            <input
              type="text"
              placeholder="ex. 12.50"
              value={decimalInput}
              onChange={(event) => setDecimalInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") handleConvert();
              }}
            />
          </label>
          <button
            className="action-button"
            type="button"
            onClick={handleConvert}
          >
            Convert
          </button>
        </div>

        {conversionError && (
          <p className="error-message" role="alert">
            {conversionError}
          </p>
        )}

        <ConversionResult result={conversionResult} />
      </section>

      <section
        id="rounding-panel"
        className="operation-panel"
        role="tabpanel"
        aria-labelledby="rounding-tab"
        hidden={activeTab !== "rounding"}
      >
        <div className="panel-heading">
          <h2>Round a value</h2>
        </div>

        <div
          className="operation-form"
          onKeyDown={(event) => {
            if (event.key === "Enter") handleRound();
          }}
        >
          <label className="field">
            <span>Input format</span>
            <select
              value={roundingInputFormat}
              onChange={(event) => {
                setRoundingInputFormat(
                  event.target.value === "Binary32 bit pattern"
                    ? "Binary32 bit pattern"
                    : "Decimal value",
                );
              }}
            >
              <option>Decimal value</option>
              <option>Binary32 bit pattern</option>
            </select>
          </label>
          <label className="field">
            <span>{roundingInputFormat}</span>
            <input
              type="text"
              placeholder={
                roundingInputFormat === "Decimal value"
                  ? "Enter a decimal value"
                  : "Enter 32 binary digits"
              }
              value={roundingInput}
              onChange={(event) => setRoundingInput(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Target precision</span>
            <input
              type="number"
              min="1"
              placeholder="Enter target precision"
              value={roundingPrecision}
              onChange={(event) => setRoundingPrecision(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Precision unit</span>
            <select
              value={precisionUnit}
              onChange={(event) =>
                setPrecisionUnit(event.target.value as PrecisionUnit)
              }
            >
              <option>Decimal digits</option>
              <option>Binary bits</option>
            </select>
          </label>
          <button
            className="action-button"
            type="button"
            onClick={handleRound}
          >
            Preview rounding
          </button>
        </div>

        {roundingResult && !roundingResult.ok && (
          <p className="error-message" role="alert">
            {roundingResult.error}
          </p>
        )}

        <RoundingPreview result={roundingResult} />
      </section>

      <section
        id="arithmetic-panel"
        className="operation-panel"
        role="tabpanel"
        aria-labelledby="arithmetic-tab"
        hidden={activeTab !== "arithmetic"}
      >
        <div className="panel-heading">
          <h2>Binary32 arithmetic</h2>
        </div>

        <div className="operation-form operation-form--arithmetic">
          <label className="field">
            <span>Operation</span>
            <select
              value={arithmeticOperation}
              onChange={(event) => {
                setArithmeticOperation(
                  event.target.value === "Multiplication"
                    ? "Multiplication"
                    : "Addition",
                );
              }}
            >
              <option>Addition</option>
              <option>Multiplication</option>
            </select>
          </label>
          <div className="operand-grid">
            <OperandField
              label="First operand"
              format={firstOperandFormat}
              onFormatChange={setFirstOperandFormat}
            />
            <OperandField
              label="Second operand"
              format={secondOperandFormat}
              onFormatChange={setSecondOperandFormat}
            />
          </div>
          <button className="action-button" type="button" disabled>
            {arithmeticOperation === "Addition"
              ? "Add values"
              : "Multiply values"}
          </button>
        </div>

        <ArithmeticPreview operation={arithmeticOperation} />
      </section>
    </main>
  );
}

function OperandField({
  label,
  format,
  onFormatChange,
}: {
  label: string;
  format: OperandFormat;
  onFormatChange: (format: OperandFormat) => void;
}) {
  return (
    <fieldset className="operand-field">
      <legend>{label}</legend>
      <label className="field">
        <span>Input format</span>
        <select
          aria-label={`${label} format`}
          value={format}
          onChange={(event) => {
            onFormatChange(
              event.target.value === "IEEE-754 hex"
                ? "IEEE-754 hex"
                : "Decimal value",
            );
          }}
        >
          <option>Decimal value</option>
          <option>IEEE-754 hex</option>
        </select>
      </label>
      <label className="field">
        <span>{format}</span>
        <input
          type="text"
          placeholder={
            format === "Decimal value"
              ? "Enter a decimal value"
              : "Enter an IEEE-754 hex value"
          }
        />
      </label>
    </fieldset>
  );
}

function groupBits(bits: string): string {
  return bits.replace(/\B(?=(\d{4})+(?!\d))/g, " ");
}

function RoundingPreview({ result }: { result: RoundingResult | null }) {
  const rows = result?.ok ? result.rows : null;
  return (
    <section className="result-panel" aria-label="Rounding mode previews">
      <div className="result-heading">
        <div>
          <h3>Rounding previews</h3>
          <p>
            {result?.ok
              ? `Exact input value: ${result.input}`
              : "Each mode will show a result after you preview rounding."}
          </p>
        </div>
        <span className="result-status">
          {rows ? "Calculated" : "Not calculated"}
        </span>
      </div>
      <div className="rounding-preview">
        <table>
          <thead>
            <tr>
              <th scope="col">Rounding mode</th>
              <th scope="col">Result preview</th>
            </tr>
          </thead>
          <tbody>
            {roundingModes.map((mode) => {
              const row = rows?.find((r) => r.label === mode);
              return (
                <tr key={mode}>
                  <th scope="row">{mode}</th>
                  <td>{row ? row.value : "Not calculated"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ArithmeticPreview({ operation }: { operation: ArithmeticOperation }) {
  const steps =
    operation === "Addition"
      ? [
          "Align binary points by matching exponents",
          "Add significands",
          "Normalize result and check for overflow/underflow",
          "Round and renormalize if necessary",
        ]
      : [
          "Add exponents (E1 + E2 - 127 for biased exponents)",
          "Multiply significands",
          "Normalize result and check for overflow/underflow",
          "Round and renormalize if necessary",
          "Determine the result sign from the operand signs",
        ];

  return (
    <section className="result-panel" aria-label={`${operation} steps`}>
      <div className="result-heading">
        <div>
          <h3>{operation} steps</h3>
          <p>Step-by-step result placeholders; no arithmetic is performed.</p>
        </div>
        <span className="result-status">Not calculated</span>
      </div>
      <ol className="step-list">
        {steps.map((step, index) => (
          <li className="step-item" key={step}>
            <span className="step-number">Step {index + 1}</span>
            <span className="step-name">{step}</span>
            <span className="step-placeholder">Not calculated</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ConversionResult({ result }: { result: BinConversion | null }) {
  const bitFields = [
    ["Sign (1 bit)", "bit-field--sign", result?.signBit],
    [
      "Exponent (8 bits)",
      "bit-field--exponent",
      result ? groupBits(result.expBits) : undefined,
    ],
    [
      "Fraction (23 bits)",
      "bit-field--fraction",
      result ? groupBits(result.fracBits) : undefined,
    ],
  ] as const;

  return (
    <section className="conversion-result" aria-label="Conversion result">
      <h3>Result {result ? `(${result.type})` : ""}</h3>
      <div className="bit-fields">
        {bitFields.map(([label, className, value]) => (
          <div className={`bit-field ${className}`} key={label}>
            <span>{label}</span>
            <span className="result-placeholder">
              {value ?? "Not calculated"}
            </span>
          </div>
        ))}
      </div>
      <div className="result-outputs">
        <div className="result-output result-output--binary">
          <span>Full bit pattern</span>
          <span className="result-placeholder">
            {result ? result.fullBits : "Not calculated"}
          </span>
        </div>
        <div className="result-output">
          <span>Hexadecimal</span>
          <span className="result-placeholder">
            {result ? result.hex : "Not calculated"}
          </span>
        </div>
        <div className="result-output">
          <span>Stored decimal value</span>
          <span className="result-placeholder">
            {result ? result.storedDec : "Not calculated"}
          </span>
        </div>
      </div>
    </section>
  );
}