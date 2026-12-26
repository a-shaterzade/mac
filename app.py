"""
MAC TENSOR - Symbolic Mathematical Problem Solver
Unified single-file backend application (Flask + SymPy + NumPy + SQLite + Desktop/PySide6 & PyInstaller compatible).
"""

from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
import sympy as sp
from flask import Flask, jsonify, render_template, request, send_from_directory
from sympy.calculus.util import continuous_domain, function_range
from sympy.core.relational import Relational
from sympy.logic.boolalg import Boolean
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)
from sympy.solvers.inequalities import reduce_inequalities


# ==============================================================================
# 1. PATHS, LOGGING & SETTINGS
# ==============================================================================

def get_base_dir() -> Path:
    """Resolve base directory for both normal execution and PyInstaller frozen bundles."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent


def get_data_dir() -> Path:
    """Resolve writable directory for SQLite history, cache, and user settings."""
    if getattr(sys, "frozen", False):
        appdata = os.environ.get("APPDATA") or os.path.expanduser("~")
        target = Path(appdata) / "MAC_TENSOR"
    else:
        target = get_base_dir() / "data"
    target.mkdir(parents=True, exist_ok=True)
    return target


BASE_DIR = get_base_dir()
DATA_DIR = get_data_dir()
DB_PATH = DATA_DIR / "mac_tensor_history.db"
SETTINGS_PATH = DATA_DIR / "mac_tensor_settings.json"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] MAC-TENSOR | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("mac_tensor")

DEFAULT_SETTINGS: Dict[str, Any] = {
    "appName": "Mac Tensor",
    "defaultSubject": "Algebra",
    "angleMode": "radians",
    "decimalPrecision": 6,
    "fractionDisplay": "exact",
    "answerMode": "auto",
    "stepDetailLevel": "detailed",
    "showSolution": True,
    "showVerification": True,
    "showDomainWarnings": True,
    "autoClosingParens": True,
    "implicitMultiplication": True,
    "graphTheme": "mac-dark",
    "graphGrid": True,
    "graphShowExtrema": True,
    "showExamples": False,
    "language": "en",
    "calculationTimeoutSec": 8.0,
    "maxExpressionLength": 2000,
}

EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="tensor_worker")
CACHE_LOCK = threading.Lock()
COMPUTE_CACHE: Dict[str, Tuple[float, Dict[str, Any]]] = {}
CACHE_TTL_SECONDS = 300.0
MAX_CACHE_ENTRIES = 256


def load_settings() -> Dict[str, Any]:
    settings = dict(DEFAULT_SETTINGS)
    if SETTINGS_PATH.exists():
        try:
            with open(SETTINGS_PATH, "r", encoding="utf-8") as fh:
                stored = json.load(fh)
            if isinstance(stored, dict):
                settings.update(stored)
        except Exception as exc:
            logger.warning("Failed to load settings file, using defaults: %s", exc)
    return settings


def save_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    current = load_settings()
    allowed_keys = set(DEFAULT_SETTINGS.keys()) - {"appName"}
    for key, val in updates.items():
        if key in allowed_keys:
            current[key] = val

    try:
        prec = int(current.get("decimalPrecision", 6))
        current["decimalPrecision"] = max(2, min(15, prec))
    except (TypeError, ValueError):
        current["decimalPrecision"] = 6

    try:
        timeout_val = float(current.get("calculationTimeoutSec", 8.0))
        current["calculationTimeoutSec"] = max(1.0, min(30.0, timeout_val))
    except (TypeError, ValueError):
        current["calculationTimeoutSec"] = 8.0

    with open(SETTINGS_PATH, "w", encoding="utf-8") as fh:
        json.dump(current, fh, indent=2, ensure_ascii=False)
    return load_settings()


def _cache_get(key: str) -> Optional[Dict[str, Any]]:
    now = time.time()
    with CACHE_LOCK:
        item = COMPUTE_CACHE.get(key)
        if not item:
            return None
        ts, payload = item
        if now - ts > CACHE_TTL_SECONDS:
            COMPUTE_CACHE.pop(key, None)
            return None
        return json.loads(json.dumps(payload))


def _cache_set(key: str, payload: Dict[str, Any]) -> None:
    now = time.time()
    with CACHE_LOCK:
        if len(COMPUTE_CACHE) >= MAX_CACHE_ENTRIES:
            oldest_key = min(COMPUTE_CACHE.keys(), key=lambda k: COMPUTE_CACHE[k][0])
            COMPUTE_CACHE.pop(oldest_key, None)
        COMPUTE_CACHE[key] = (now, json.loads(json.dumps(payload)))


def run_with_timeout(fn: Callable[[], Any], timeout_sec: float) -> Any:
    future = EXECUTOR.submit(fn)
    try:
        return future.result(timeout=timeout_sec)
    except FutureTimeoutError as exc:
        future.cancel()
        raise MathEngineError(
            f"Computation exceeded the {timeout_sec:.1f}s execution limit. Simplify the expression or increase the timeout in Settings.",
            code="COMPUTATION_TIMEOUT",
            status_code=408,
        ) from exc


# ==============================================================================
# 2. STEP FORMATTING, LATEX & DOMAIN GUARDRAILS
# ==============================================================================

class MathEngineError(Exception):
    """Domain error for invalid syntax, unsupported operations, or computation limits."""

    def __init__(
        self,
        message: str,
        code: str = "MATH_ERROR",
        status_code: int = 400,
        warnings: Optional[List[str]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.warnings = warnings or []


def make_step(
    num: int,
    title: str,
    explanation: str,
    expr_text: str,
    latex_text: str = "",
    rule: str = "",
) -> Dict[str, Any]:
    return {
        "step": num,
        "title": title,
        "rule": rule or title,
        "explanation": explanation,
        "expression": expr_text,
        "latex": latex_text or expr_text,
    }


def format_expr(expr: Any, precision: int = 6, fraction_mode: str = "exact") -> str:
    if expr is None:
        return ""
    if isinstance(expr, (list, tuple)):
        return ", ".join(format_expr(item, precision, fraction_mode) for item in expr)
    if isinstance(expr, dict):
        return ", ".join(f"{k} = {format_expr(v, precision, fraction_mode)}" for k, v in expr.items())
    if expr is sp.S.EmptySet:
        return "∅"
    if expr is sp.S.Reals:
        return "(-∞, ∞)"
    if isinstance(expr, sp.Interval):
        left = "(" if expr.left_open else "["
        right = ")" if expr.right_open else "]"
        start = format_expr(expr.start, precision, fraction_mode).replace("oo", "∞")
        end = format_expr(expr.end, precision, fraction_mode).replace("oo", "∞")
        return f"{left}{start}, {end}{right}"
    if isinstance(expr, sp.Union):
        return " ∪ ".join(format_expr(part, precision, fraction_mode) for part in expr.args)
    if isinstance(expr, sp.FiniteSet):
        return "{" + ", ".join(format_expr(item, precision, fraction_mode) for item in expr) + "}"
    if isinstance(expr, sp.Basic):
        if fraction_mode == "decimal" and not expr.free_symbols:
            try:
                val = expr.evalf(precision)
                return str(val).replace("**", "^")
            except Exception:
                pass
        return str(expr).replace("**", "^")
    return str(expr).replace("**", "^")


def format_latex(expr: Any) -> str:
    if expr is None:
        return ""
    if isinstance(expr, (list, tuple)):
        return r",\;".join(format_latex(item) for item in expr)
    if isinstance(expr, dict):
        return r",\;".join(fr"{sp.latex(k)} = {sp.latex(v)}" for k, v in expr.items())
    if isinstance(expr, sp.Basic):
        return sp.latex(expr)
    return str(expr)


def find_domain_restrictions(expr: sp.Expr, var: Optional[sp.Symbol]) -> List[str]:
    warnings: List[str] = []
    if var is None:
        return warnings
    for sub in sp.preorder_traversal(expr):
        if isinstance(sub, sp.Pow):
            if sub.exp.is_negative or (sub.exp.is_number and float(sub.exp.evalf()) < 0):
                try:
                    zeros = sp.solve(sp.Eq(sub.base, 0), var)
                    for z in zeros:
                        if z.is_real or not z.free_symbols:
                            warnings.append(f"Domain restriction: {var.name} != {format_expr(z)} (denominator zero).")
                except Exception:
                    pass
            if isinstance(sub.exp, sp.Rational) and sub.exp.q % 2 == 0 and sub.exp.q != 0:
                warnings.append(f"Even root requires radicand ({format_expr(sub.base)}) >= 0 over reals.")
        elif isinstance(sub, sp.log):
            warnings.append(f"Logarithm argument requires ({format_expr(sub.args[0])}) > 0.")
    seen = set()
    unique: List[str] = []
    for w in warnings:
        if w not in seen:
            seen.add(w)
            unique.append(w)
    return unique


# ==============================================================================
# 3. INPUT NORMALIZATION & PARSER
# ==============================================================================

SUPERSCRIPT_MAP = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻", "0123456789+-")
SUBSCRIPT_MAP = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")

ALLOWED_SYMBOLS: Dict[str, sp.Symbol] = {
    "x": sp.Symbol("x", real=True),
    "y": sp.Symbol("y", real=True),
    "z": sp.Symbol("z", real=True),
    "theta": sp.Symbol("theta", real=True),
    "n": sp.Symbol("n", integer=True),
    "a": sp.Symbol("a", real=True),
    "b": sp.Symbol("b", real=True),
    "c": sp.Symbol("c", real=True),
    "t": sp.Symbol("t", real=True),
    "k": sp.Symbol("k", integer=True),
    "m": sp.Symbol("m", real=True),
    "r": sp.Symbol("r", real=True),
    "u": sp.Symbol("u", real=True),
    "v": sp.Symbol("v", real=True),
}


def _eval_limit_call(body: Any, var: Any, to_val: Any) -> sp.Expr:
    sym = var if isinstance(var, sp.Symbol) else sp.Symbol(str(var), real=True)
    return sp.limit(sp.sympify(body), sym, sp.sympify(to_val))


def _eval_sum_call(body: Any, limits_spec: Any) -> sp.Expr:
    b_expr = sp.sympify(body)
    if isinstance(limits_spec, (tuple, list)) and len(limits_spec) == 3:
        idx_sym, start_v, end_v = limits_spec
        s_sym = idx_sym if isinstance(idx_sym, sp.Symbol) else sp.Symbol(str(idx_sym), integer=True)
        return sp.summation(b_expr, (s_sym, sp.sympify(start_v), sp.sympify(end_v)))
    return sp.summation(b_expr, limits_spec)


def _eval_integral_call(body: Any, var_or_limits: Any) -> sp.Expr:
    b_expr = sp.sympify(body)
    if isinstance(var_or_limits, (tuple, list)) and len(var_or_limits) == 3:
        var_sym, lo_v, hi_v = var_or_limits
        v_sym = var_sym if isinstance(var_sym, sp.Symbol) else sp.Symbol(str(var_sym), real=True)
        return sp.integrate(b_expr, (v_sym, sp.sympify(lo_v), sp.sympify(hi_v)))
    v_sym = var_or_limits if isinstance(var_or_limits, sp.Symbol) else sp.Symbol(str(var_or_limits), real=True)
    return sp.integrate(b_expr, v_sym)


def _perm_call(n_val: Any, r_val: Any) -> sp.Expr:
    n_e = sp.sympify(n_val)
    r_e = sp.sympify(r_val)
    return sp.factorial(n_e) / sp.factorial(n_e - r_e)


def _comb_call(n_val: Any, r_val: Any) -> sp.Expr:
    return sp.binomial(sp.sympify(n_val), sp.sympify(r_val))


def _mean_call(*vals: Any) -> sp.Expr:
    items = [sp.sympify(v) for v in vals]
    if not items:
        raise MathEngineError("mean(...) requires at least one value.", code="EMPTY_STATS_INPUT")
    return sp.Add(*items) / len(items)


def _variance_call(*vals: Any) -> sp.Expr:
    items = [sp.sympify(v) for v in vals]
    if len(items) < 2:
        raise MathEngineError("variance(...) requires at least two values.", code="INSUFFICIENT_STATS_INPUT")
    mu = sp.Add(*items) / len(items)
    return sp.Add(*((x_i - mu) ** 2 for x_i in items)) / (len(items) - 1)


def _std_call(*vals: Any) -> sp.Expr:
    return sp.sqrt(_variance_call(*vals))


ALLOWED_LOCALS: Dict[str, Any] = {
    **ALLOWED_SYMBOLS,
    "e": sp.E,
    "E": sp.E,
    "pi": sp.pi,
    "I": sp.I,
    "oo": sp.oo,
    "sqrt": sp.sqrt,
    "cbrt": lambda arg: sp.Pow(arg, sp.Rational(1, 3)),
    "root": lambda expr, deg: sp.Pow(expr, sp.Rational(1, deg)),
    "Abs": sp.Abs,
    "abs": sp.Abs,
    "ln": sp.log,
    "log": lambda arg, base=10: sp.log(arg, base),
    "exp": sp.exp,
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "sec": sp.sec,
    "csc": sp.csc,
    "cot": sp.cot,
    "asin": sp.asin,
    "acos": sp.acos,
    "atan": sp.atan,
    "sinh": sp.sinh,
    "cosh": sp.cosh,
    "tanh": sp.tanh,
    "gcd": sp.gcd,
    "lcm": sp.lcm,
    "binomial": sp.binomial,
    "factorial": sp.factorial,
    "perm": _perm_call,
    "comb": _comb_call,
    "mean": _mean_call,
    "variance": _variance_call,
    "std": _std_call,
    "Limit": _eval_limit_call,
    "Sum": _eval_sum_call,
    "Integral": _eval_integral_call,
}


def check_balanced_delimiters(raw: str) -> Optional[str]:
    pairs = {")": "(", "]": "[", "}": "{"}
    openers = set(pairs.values())
    stack: List[str] = []
    for ch in raw:
        if ch in openers:
            stack.append(ch)
        elif ch in pairs:
            if not stack or stack[-1] != pairs[ch]:
                return f"Unbalanced closing delimiter '{ch}'."
            stack.pop()
    if stack:
        return f"Unclosed opening delimiter '{stack[-1]}'."
    return None


def normalize_math_text(raw_input: str, max_len: int = 2000) -> str:
    """Normalize plain math and common LaTeX into the parser's safe input grammar."""
    if not isinstance(raw_input, str):
        raise MathEngineError("Mathematical input must be a text string.", code="INVALID_INPUT")

    text = raw_input.strip()
    if not text:
        raise MathEngineError("Please enter a mathematical expression, equation, or system.", code="EMPTY_INPUT")
    if len(text) > max_len:
        raise MathEngineError(
            f"Expression length ({len(text)}) exceeds the maximum limit of {max_len} characters.",
            code="EXPRESSION_TOO_LONG",
        )

    text = text.replace(r"\(", "").replace(r"\)", "")
    text = text.replace(r"\[", "").replace(r"\]", "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")

    matrix_match = re.search(
        r"\\begin\{([pbv]?matrix)\}(.*?)\\end\{\1\}",
        text,
        flags=re.DOTALL,
    )
    if matrix_match:
        body = matrix_match.group(2)
        body = re.sub(r"\\\\", ";", body)
        body = body.replace("&", ",")
        rows = [row.strip() for row in body.split(";") if row.strip()]
        text = "[[" + "],[".join(row.strip().strip(",") for row in rows) + "]]"

    text = re.sub(r"\\begin\{(?:cases|aligned|array)\}(?:\[[^\]]*\])?", "", text)
    text = re.sub(r"\\end\{(?:cases|aligned|array)\}", "", text)
    text = re.sub(r"\\\\(?:\s*)", ";", text)
    text = text.replace("&", " ")

    text = re.sub(r"\\(?:left|right)\b", "", text)
    text = re.sub(r"\\(?:displaystyle|textstyle|scriptstyle)\b", "", text)
    text = re.sub(r"\\(?:,|;|:|!|quad|qquad)\s*", " ", text)
    text = re.sub(r"\\(?:text|mathrm|operatorname)\{([^{}]*)\}", r"\1", text)

    for _ in range(30):
        updated = re.sub(
            r"\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}",
            lambda m: f"(({m.group(1)})/({m.group(2)}))",
            text,
        )
        updated = re.sub(
            r"\\sqrt\s*\[([^\[\]]+)\]\s*\{([^{}]*)\}",
            lambda m: f"root(({m.group(2)}),({m.group(1)}))",
            updated,
        )
        updated = re.sub(
            r"\\sqrt\s*\{([^{}]*)\}",
            lambda m: f"sqrt(({m.group(1)}))",
            updated,
        )
        updated = re.sub(
            r"\\abs\s*\{([^{}]*)\}",
            lambda m: f"Abs(({m.group(1)}))",
            updated,
        )
        if updated == text:
            break
        text = updated

    text = re.sub(
        r"\\log_\{([^{}]+)\}\s*\(([^()]*)\)",
        lambda m: f"log(({m.group(2)}),({m.group(1)}))",
        text,
    )
    text = re.sub(
        r"\\log_([A-Za-z0-9]+)\s*\(([^()]*)\)",
        lambda m: f"log(({m.group(2)}),({m.group(1)}))",
        text,
    )

    command_map = {
        r"\arcsin": "asin", r"\arccos": "acos", r"\arctan": "atan",
        r"\sin": "sin", r"\cos": "cos", r"\tan": "tan",
        r"\sec": "sec", r"\csc": "csc", r"\cot": "cot",
        r"\sinh": "sinh", r"\cosh": "cosh", r"\tanh": "tanh",
        r"\ln": "ln", r"\log": "log", r"\exp": "exp",
        r"\pi": "pi", r"\theta": "theta", r"\infty": "oo", r"\cdot": "*",
        r"\times": "*", r"\div": "/", r"\pm": "+-",
        r"\leq": "<=", r"\le": "<=", r"\geq": ">=", r"\ge": ">=",
        r"\neq": "!=", r"\ne": "!=", r"\approx": "=",
    }
    for command, replacement in command_map.items():
        text = text.replace(command, replacement)

    text = text.replace("−", "-").replace("–", "-").replace("—", "-")
    text = text.replace("×", "*").replace("·", "*").replace("⋅", "*")
    text = text.replace("÷", "/").replace("≤", "<=").replace("≥", ">=")
    text = text.replace("≠", "!=").replace("≈", "=")
    text = text.replace("π", "pi").replace("θ", "theta").replace("∞", "oo").replace("∛", "cbrt")
    text = re.sub(r"\|([^|]+)\|", r"Abs(\1)", text)
    text = re.sub(r"(?<![A-Za-z_])i(?![A-Za-z0-9_])", "I", text)
    text = text.replace("eˣ", "exp(x)").replace("10ˣ", "10^(x)")
    text = text.replace("ⁿ", "^(n)").replace("⁻¹", "^(-1)")
    text = text.translate(SUPERSCRIPT_MAP).translate(SUBSCRIPT_MAP)

    text = re.sub(r"\b([A-Za-z])(\d+)\b", r"\1_\2", text)
    text = re.sub(r"([A-Za-z])\s*_\s*\{\s*(\d+)\s*\}", r"\1_\2", text)
    text = re.sub(r"(?<![A-Za-z0-9_])([A-Za-z])\s*_\s*(\d+)\b", r"\1_\2", text)

    text = text.replace(r"\{", "(").replace(r"\}", ")")
    text = text.replace("{", "(").replace("}", ")")
    text = text.replace(r"\langle", "<").replace(r"\rangle", ">").replace("⟨", "<").replace("⟩", ">")
    text = text.replace(r"\,", " ").replace(r"\;", " ")
    text = text.replace("\\", " ")
    text = re.sub(r"\s+", " ", text).strip()

    delim_err = check_balanced_delimiters(text)
    if delim_err:
        raise MathEngineError(delim_err, code="UNBALANCED_DELIMITERS")
    return text


def parse_single_side(side_str: str, implicit_mult: bool = True) -> sp.Expr:
    """Parse one algebraic side safely into a SymPy Expr."""
    cleaned = side_str.strip()
    if not cleaned:
        raise MathEngineError("Missing expression on one side of the operator.", code="EMPTY_SIDE")

    if "__" in cleaned or re.search(r" (eval|exec|open|import|os|sys|subprocess|compile|globals|locals) ", cleaned):
        raise MathEngineError("Disallowed token in expression.", code="FORBIDDEN_TOKEN")

    if "+-" in cleaned:
        raise MathEngineError(
            "Ambiguous '+-' notation: write '+' and '-' as separate expressions or use parentheses.",
            code="AMBIGUOUS_NOTATION",
        )

    cleaned = re.sub(r"(\d+(?:\.\d+)?)\s*%", r"(\1/100)", cleaned)

    transforms = list(standard_transformations)
    transforms.append(convert_xor)
    if implicit_mult:
        transforms.append(implicit_multiplication_application)

    try:
        expr = parse_expr(
            cleaned,
            local_dict=ALLOWED_LOCALS,
            global_dict={
                "__builtins__": {},
                "Integer": sp.Integer,
                "Number": sp.Number,
                "Float": sp.Float,
                "Rational": sp.Rational,
                "Symbol": sp.Symbol,
                "Function": sp.Function,
                "Add": sp.Add,
                "Mul": sp.Mul,
                "Pow": sp.Pow,
                "Tuple": sp.Tuple,
                "factorial": sp.factorial,
            },
            transformations=transforms,
            evaluate=True,
        )
    except MathEngineError:
        raise
    except SyntaxError as exc:
        raise MathEngineError(f"Syntax error while parsing '{side_str}'.", code="SYNTAX_ERROR") from exc
    except ZeroDivisionError as exc:
        raise MathEngineError("Division by zero encountered while parsing expression.", code="DIVISION_BY_ZERO") from exc
    except Exception as exc:
        raise MathEngineError(f"Unable to parse mathematical expression '{side_str}': {exc}", code="PARSE_ERROR") from exc

    if isinstance(expr, Relational) or expr in (sp.true, sp.false) or isinstance(expr, Boolean):
        raise MathEngineError("Unexpected relational or Boolean operator inside a single side.", code="RELATIONAL_ERROR")
    if expr.has(sp.zoo, sp.nan):
        raise MathEngineError("The expression is undefined (for example, division by zero).", code="DIVISION_BY_ZERO")

    for p in expr.atoms(sp.Pow):
        if p.exp.is_number:
            try:
                val = abs(float(p.exp.evalf()))
                if val > 100:
                    raise MathEngineError(
                        f"Exponent magnitude ({val}) exceeds safe symbolic limit (100).",
                        code="EXPONENT_TOO_LARGE",
                    )
            except MathEngineError:
                raise
            except Exception:
                pass

    return expr


def extract_variables(expr: sp.Expr) -> List[sp.Symbol]:
    """Return sorted list of free algebraic variables (excluding Euler's e and imaginary I)."""
    syms = [s for s in expr.free_symbols if s not in (sp.E, sp.I)]
    priority = ["x", "y", "z", "theta", "n", "a", "b", "c", "t", "k", "m", "r", "u", "v"]
    syms.sort(key=lambda s: (priority.index(s.name) if s.name in priority else 99, s.name))
    return syms


CONCEPT_STYLES: Dict[str, List[str]] = {
    "Linear Algebra": ["#38bdf8", "rgba(56,189,248,.09)", "rgba(56,189,248,.25)"],
    "Vectors": ["#38bdf8", "rgba(56,189,248,.09)", "rgba(56,189,248,.25)"],
    "Systems of Equations": ["#60a5fa", "rgba(96,165,250,.09)", "rgba(96,165,250,.25)"],
    "Inequalities": ["#f87171", "rgba(248,113,113,.09)", "rgba(248,113,113,.25)"],
    "Equations": ["#34d399", "rgba(52,211,153,.09)", "rgba(52,211,153,.25)"],
    "Quadratic Equations": ["#34d399", "rgba(52,211,153,.09)", "rgba(52,211,153,.25)"],
    "Calculus — Derivatives": ["#fb923c", "rgba(251,146,60,.09)", "rgba(251,146,60,.25)"],
    "Calculus — Integrals": ["#fb923c", "rgba(251,146,60,.09)", "rgba(251,146,60,.25)"],
    "Limits & Series": ["#f59e0b", "rgba(245,158,11,.09)", "rgba(245,158,11,.25)"],
    "Sequences": ["#f59e0b", "rgba(245,158,11,.09)", "rgba(245,158,11,.25)"],
    "Trigonometry": ["#a78bfa", "rgba(167,139,250,.09)", "rgba(167,139,250,.25)"],
    "Logarithms & Exponentials": ["#c4b5fd", "rgba(196,181,253,.09)", "rgba(196,181,253,.25)"],
    "Radicals & Rational Exponents": ["#2dd4bf", "rgba(45,212,191,.09)", "rgba(45,212,191,.25)"],
    "Rational Functions": ["#f472b6", "rgba(244,114,182,.09)", "rgba(244,114,182,.25)"],
    "Polynomials": ["#818cf8", "rgba(129,140,248,.09)", "rgba(129,140,248,.25)"],
    "Complex Numbers": ["#e879f9", "rgba(232,121,249,.09)", "rgba(232,121,249,.25)"],
    "Statistics & Combinatorics": ["#facc15", "rgba(250,204,21,.09)", "rgba(250,204,21,.25)"],
    "Multivariable Algebra": ["#94a3b8", "rgba(148,163,184,.09)", "rgba(148,163,184,.25)"],
    "Symbolic Algebra": ["#94a3b8", "rgba(148,163,184,.09)", "rgba(148,163,184,.25)"],
    "Units & Dimensional Analysis": ["#22d3ee", "rgba(34,211,238,.10)", "rgba(34,211,238,.28)"],
}


CONCEPT_CATEGORY_MAP: Dict[str, str] = {
    "Linear Algebra": "linear",
    "Vectors": "linear",
    "Systems of Equations": "algebra",
    "Inequalities": "algebra",
    "Equations": "algebra",
    "Quadratic Equations": "algebra",
    "Calculus — Derivatives": "calculus",
    "Calculus — Integrals": "calculus",
    "Limits & Series": "calculus",
    "Sequences": "sequences",
    "Trigonometry": "trigonometry",
    "Logarithms & Exponentials": "algebra",
    "Radicals & Rational Exponents": "algebra",
    "Rational Functions": "algebra",
    "Polynomials": "algebra",
    "Complex Numbers": "complex",
    "Statistics & Combinatorics": "statistics",
    "Multivariable Algebra": "calculus",
    "Symbolic Algebra": "algebra",
    "Units & Dimensional Analysis": "units",
}

PROBLEM_TYPE_LABELS: Dict[str, str] = {
    "matrix": "Matrix & Linear Algebra",
    "vector": "Vector Analysis",
    "system_of_equations": "System of Equations",
    "system": "System of Equations",
    "inequality": "Inequality",
    "linear_inequality": "Linear Inequality",
    "quadratic_inequality": "Quadratic Inequality",
    "equation": "Equation",
    "linear_equation": "Linear Equation",
    "quadratic_equation": "Quadratic Equation",
    "polynomial_equation": "Polynomial Equation",
    "radical_equation": "Radical Equation",
    "absolute_value_equation": "Absolute Value Equation",
    "trigonometric_equation": "Trigonometric Equation",
    "transcendental_equation": "Transcendental Equation",
    "sequence": "Sequence & Series",
    "calculus_expression": "Calculus",
    "calculus": "Calculus",
    "logarithmic_expression": "Logarithmic Expression",
    "radical_expression": "Radical Expression",
    "complex_number": "Complex Number",
    "complex": "Complex Number",
    "rational_expression": "Rational Expression",
    "quadratic_expression": "Quadratic Expression",
    "linear_expression": "Linear Expression",
    "polynomial": "Polynomial",
    "multivariable": "Multivariable Function f(x, y)",
    "parametric_polar": "Parametric / Polar Curve",
    "statistics": "Statistics & Probability",
    "physical_units": "Physical Quantity & Units",
    "algebraic_expression": "Algebraic Expression / Function",
}


def to_math_display_py(text: Any) -> str:
    if text is None:
        return ""
    s = str(text)
    s = s.replace("**", "^")
    s = s.replace("<=", "≤").replace(">=", "≥").replace("!=", "≠")
    s = s.replace("oo", "∞").replace("pi", "π").replace("theta", "θ")
    s = re.sub(r"\bsqrt\s*\(", "√(", s)
    s = re.sub(r"\bcbrt\s*\(", "∛(", s)
    s = re.sub(r"(?<![A-Za-z0-9_])I(?![A-Za-z0-9_])", "i", s)
    s = re.sub(r"(?<=\d)\s*\*\s*(?=\d)", " × ", s)
    s = re.sub(r"\s*\*\s*(?=[A-Za-zπθ√∛(])", "", s)
    s = re.sub(r"(?<=[A-Za-zπθ)])\s*\*\s*(?=[A-Za-zπθ√∛(0-9])", "", s)
    s = s.replace("*", " × ")
    return s


def detect_concepts(
    kind: str,
    ptype: str,
    operation: str = "auto",
    exprs: Optional[List[sp.Expr]] = None,
) -> List[Dict[str, Any]]:
    labels: List[str] = []

    def add_concept(name: str) -> None:
        if name not in labels:
            labels.append(name)

    if kind == "matrix":
        add_concept("Linear Algebra")
    elif kind in ("vector", "vector_operation"):
        add_concept("Vectors")
        add_concept("Linear Algebra")
    elif kind == "system":
        add_concept("Systems of Equations")
    elif kind == "inequality":
        add_concept("Inequalities")
    elif kind == "equation":
        add_concept("Quadratic Equations" if ptype == "quadratic_equation" else "Equations")

    if ptype == "sequence":
        add_concept("Sequences")
    if operation in ("derivative", "derivative2", "derivative3", "partial_x", "partial_y"):
        add_concept("Calculus — Derivatives")
    elif operation == "integral":
        add_concept("Calculus — Integrals")

    all_vars: set[str] = set()
    for e in (exprs or []):
        if not isinstance(e, sp.Basic):
            continue
        for v in extract_variables(e):
            all_vars.add(v.name)
        if e.has(sp.Derivative):
            add_concept("Calculus — Derivatives")
        if e.has(sp.Integral):
            add_concept("Calculus — Integrals")
        if e.has(sp.Limit, sp.Sum):
            add_concept("Limits & Series")
        if e.has(sp.sin, sp.cos, sp.tan, sp.sec, sp.csc, sp.cot, sp.asin, sp.acos, sp.atan, sp.sinh, sp.cosh, sp.tanh):
            add_concept("Trigonometry")
        if e.has(sp.log, sp.exp):
            add_concept("Logarithms & Exponentials")
        if e.has(sp.sqrt) or any(p.exp.is_Rational and p.exp.q != 1 for p in e.atoms(sp.Pow)):
            add_concept("Radicals & Rational Exponents")
        if e.has(sp.I):
            add_concept("Complex Numbers")
        if e.has(sp.binomial, sp.factorial):
            add_concept("Statistics & Combinatorics")
        _, den = sp.fraction(sp.together(e))
        if den != 1 and den.free_symbols:
            add_concept("Rational Functions")
        if ptype in ("polynomial", "quadratic_expression", "linear_expression"):
            add_concept("Polynomials")

    if len(all_vars) >= 2:
        add_concept("Multivariable Algebra")
    if not labels:
        add_concept("Symbolic Algebra")

    return [
        {
            "label": lbl,
            "category": CONCEPT_CATEGORY_MAP.get(lbl, "algebra"),
            "color": CONCEPT_STYLES.get(lbl, CONCEPT_STYLES["Symbolic Algebra"]),
        }
        for lbl in labels
    ]


def parse_substitutions_text(subs_raw: str, implicit_mult: bool = True) -> Dict[sp.Symbol, sp.Expr]:
    subs_map: Dict[sp.Symbol, sp.Expr] = {}
    if not subs_raw or not str(subs_raw).strip():
        return subs_map
    norm_subs = normalize_math_text(str(subs_raw))
    parts = [p.strip() for p in re.split(r"[,;\n]+", norm_subs) if p.strip()]
    for part in parts:
        if "=" not in part:
            raise MathEngineError(
                f"Invalid substitution '{part}'. Use format like 'x = 2' or 'a = 3, b = -1'.",
                code="INVALID_SUBSTITUTION",
            )
        var_str, val_str = part.split("=", 1)
        var_clean = var_str.strip()
        if not re.match(r"^[A-Za-z][A-Za-z0-9_]*$", var_clean):
            raise MathEngineError(f"Invalid variable name '{var_clean}' in substitution.", code="INVALID_SUBSTITUTION")
        sym = ALLOWED_SYMBOLS.get(var_clean) or sp.Symbol(var_clean, real=True)
        val_expr = parse_single_side(val_str, implicit_mult=implicit_mult)
        subs_map[sym] = val_expr
    return subs_map


def parse_matrix_literal(raw_text: str, implicit_mult: bool = True) -> Optional[sp.Matrix]:
    s = raw_text.strip()
    m = re.match(r"^(?:matrix|mat)\s*\((.*)\)$", s, flags=re.IGNORECASE | re.DOTALL)
    inner = m.group(1).strip() if m else s
    if not (inner.startswith("[[") and inner.endswith("]]")):
        return None
    try:
        row_chunks = re.findall(r"\[([^\[\]]+)\]", inner[1:-1])
        if not row_chunks:
            raise MathEngineError("Matrix must contain at least one row.", code="MATRIX_DIMENSION_ERROR")
        rows: List[List[sp.Expr]] = []
        for rc in row_chunks:
            cols = [parse_single_side(c, implicit_mult) for c in rc.split(",") if c.strip()]
            if not cols:
                raise MathEngineError("Matrix rows cannot be empty.", code="MATRIX_DIMENSION_ERROR")
            rows.append(cols)
        width = len(rows[0])
        if any(len(r) != width for r in rows):
            raise MathEngineError("All rows in a matrix must have the same number of columns.", code="MATRIX_DIMENSION_ERROR")
        return sp.Matrix(rows)
    except MathEngineError:
        raise
    except Exception as exc:
        raise MathEngineError(f"Invalid matrix syntax: {exc}", code="MATRIX_PARSE_ERROR") from exc


def parse_vector_literal(raw_text: str, implicit_mult: bool = True) -> Optional[sp.Matrix]:
    s = raw_text.strip()
    if s.startswith("<") and s.endswith(">") and not any(op in s for op in ("<=", ">=", "->", "x")):
        parts = [parse_single_side(p, implicit_mult) for p in s[1:-1].split(",") if p.strip()]
        if not parts:
            raise MathEngineError("Vector cannot be empty.", code="VECTOR_DIMENSION_ERROR")
        return sp.Matrix(parts)
    v_match = re.match(r"^vec\s*\(([^()]+)\)$", s, flags=re.IGNORECASE)
    if v_match:
        parts = [parse_single_side(p, implicit_mult) for p in v_match.group(1).split(",") if p.strip()]
        if not parts:
            raise MathEngineError("Vector cannot be empty.", code="VECTOR_DIMENSION_ERROR")
        return sp.Matrix(parts)
    return None


def parse_problem_structure(normalized: str, implicit_mult: bool = True) -> Dict[str, Any]:
    vector_call = re.match(
        r"^(dot|cross|angle|projection|add|subtract)\s*\(\s*vec\(([^()]*)\)\s*,\s*vec\(([^()]*)\)\s*\)$",
        normalized,
        flags=re.IGNORECASE,
    )
    if vector_call:
        op_name = vector_call.group(1).lower()
        left_items = [x for x in vector_call.group(2).split(",") if x.strip()]
        right_items = [x for x in vector_call.group(3).split(",") if x.strip()]
        if not left_items or not right_items:
            raise MathEngineError("Both vectors in a vector operation must be non-empty.", code="VECTOR_DIMENSION_ERROR")
        left = sp.Matrix([parse_single_side(x, implicit_mult) for x in left_items])
        right = sp.Matrix([parse_single_side(x, implicit_mult) for x in right_items])
        if left.rows != right.rows:
            raise MathEngineError(
                f"Vector dimensions must match (got {left.rows}D and {right.rows}D).",
                code="VECTOR_DIMENSION_ERROR",
            )
        return {"kind": "vector_operation", "vector_a": left, "vector_b": right, "vector_operation": op_name}

    # Support infix vector operations: vec(3, 4) * vec(1, -2), <3, 4> * <1, -2>, +, -
    infix_vec = re.match(
        r"^(?:vec\s*\(([^()]+)\)|<([^<>]+)>)\s*([+\-*])\s*(?:vec\s*\(([^()]+)\)|<([^<>]+)>)$",
        normalized,
        flags=re.IGNORECASE,
    )
    if infix_vec:
        left_raw = infix_vec.group(1) if infix_vec.group(1) is not None else infix_vec.group(2)
        op_sym = infix_vec.group(3)
        right_raw = infix_vec.group(4) if infix_vec.group(4) is not None else infix_vec.group(5)
        left_items = [x for x in (left_raw or "").split(",") if x.strip()]
        right_items = [x for x in (right_raw or "").split(",") if x.strip()]
        if not left_items or not right_items:
            raise MathEngineError("Both vectors in a vector operation must be non-empty.", code="VECTOR_DIMENSION_ERROR")
        left = sp.Matrix([parse_single_side(x, implicit_mult) for x in left_items])
        right = sp.Matrix([parse_single_side(x, implicit_mult) for x in right_items])
        if left.rows != right.rows:
            raise MathEngineError(
                f"Vector dimensions must match (got {left.rows}D and {right.rows}D).",
                code="VECTOR_DIMENSION_ERROR",
            )
        # Default multiplication (*) between vectors to Dot Product for all dimensions (including 2D)
        op_name = "add" if op_sym == "+" else ("subtract" if op_sym == "-" else "dot")
        return {"kind": "vector_operation", "vector_a": left, "vector_b": right, "vector_operation": op_name}

    # Delegate extended client-side templates (parametric, polar, piecewise, extended stats, pipe eval, matrix arithmetic, numeric sequences)
    if re.search(r"\|\s*[A-Za-z]\w*\s*=", normalized):
        raise MathEngineError("Point evaluation syntax handled client-side.", code="UNSUPPORTED_OPERATION")

    if re.match(
        r"^(?:parametric|polar|piecewise|median|mode|quartiles|iqr|linreg|binompdf|normalpdf|conic|distance|midpoint|slope|Product|Derivative)\s*\(",
        normalized,
        flags=re.IGNORECASE,
    ):
        raise MathEngineError("Extended template syntax handled client-side.", code="UNSUPPORTED_OPERATION")

    if re.match(r"^[+-]?(?:\d+(?:\.\d+)?)(?:\s*,\s*[+-]?(?:\d+(?:\.\d+)?))+$", normalized):
        raise MathEngineError("Comma-separated sequence list handled client-side.", code="UNSUPPORTED_OPERATION")

    mat = parse_matrix_literal(normalized, implicit_mult)
    if mat is not None:
        return {"kind": "matrix", "matrix": mat}

    if "[[" in normalized and "]]" in normalized:
        raise MathEngineError("Matrix arithmetic expression handled client-side.", code="UNSUPPORTED_OPERATION")

    vec = parse_vector_literal(normalized, implicit_mult)
    if vec is not None:
        return {"kind": "vector", "vector": vec}

    lines = [ln.strip() for ln in re.split(r"[;\n]+", normalized) if ln.strip()]

    assignment_lines = []
    final_expression = None
    if len(lines) >= 2:
        assignment_pattern = re.compile(r"^([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.+)$")
        for line in lines[:-1]:
            match = assignment_pattern.match(line)
            if not match:
                assignment_lines = []
                break
            assignment_lines.append((match.group(1), match.group(2)))
        if assignment_lines and "=" not in lines[-1] and not any(op in lines[-1] for op in ("<", ">")):
            final_expression = lines[-1]

    if assignment_lines and final_expression is not None:
        substitutions: Dict[sp.Symbol, sp.Expr] = {}
        assignment_steps = []
        for name, value_text in assignment_lines:
            symbol = sp.Symbol(name)
            value_expr = parse_single_side(value_text, implicit_mult)
            value_expr = sp.sympify(value_expr).subs(substitutions)
            substitutions[symbol] = value_expr
            assignment_steps.append((symbol, value_expr))
        result_expr = parse_single_side(final_expression, implicit_mult).subs(substitutions, simultaneous=True)
        return {
            "kind": "expression",
            "expr": sp.simplify(result_expr),
            "assignments": assignment_steps,
            "source_expression": final_expression,
        }

    eq_lines = [ln for ln in lines if "=" in ln and not any(op in ln for op in ("<=", ">=", "!="))]
    if len(eq_lines) >= 2:
        eqs: List[Tuple[sp.Expr, sp.Expr]] = []
        for ln in eq_lines:
            l_str, r_str = ln.split("=", 1)
            eqs.append((parse_single_side(l_str, implicit_mult), parse_single_side(r_str, implicit_mult)))
        return {"kind": "system", "equations": eqs}

    ineq_match = re.search(r"(!=|<=|>=|<|>)", normalized)
    if ineq_match:
        rel_op = ineq_match.group(1)
        all_ineq_ops = re.findall(r"(!=|<=|>=|<|>)", normalized)
        if len(all_ineq_ops) == 2 and "!=" not in all_ineq_ops:
            raise MathEngineError("Compound inequality handled client-side.", code="UNSUPPORTED_OPERATION")
        parts = normalized.split(rel_op)
        if len(parts) > 2 or len(all_ineq_ops) > 1:
            raise MathEngineError(
                "Chained inequalities are not supported in a single relation; enter one inequality per expression.",
                code="CHAINED_INEQUALITY",
            )
        l_str, r_str = parts
        lhs = parse_single_side(l_str, implicit_mult)
        rhs = parse_single_side(r_str, implicit_mult)
        return {"kind": "inequality", "lhs": lhs, "rhs": rhs, "rel_op": rel_op}

    if "=" in normalized:
        if normalized.count("=") > 1:
            raise MathEngineError(
                "Multiple '=' signs detected; separate system equations with ';' or a new line.",
                code="MULTI_EQUALS",
            )
        l_str, r_str = normalized.split("=", 1)
        lhs = parse_single_side(l_str, implicit_mult)
        rhs = parse_single_side(r_str, implicit_mult)
        return {"kind": "equation", "lhs": lhs, "rhs": rhs, "rel_op": "="}

    expr = parse_single_side(normalized, implicit_mult)
    return {"kind": "expression", "expr": expr}


# ==============================================================================
# 4. CLASSIFIER & CONTEXTUAL OPERATIONS
# ==============================================================================

def detect_problem_type(
    raw_text: str,
    kind: str,
    lhs: Optional[sp.Expr] = None,
    rhs: Optional[sp.Expr] = None,
    rel_op: Optional[str] = None,
    equations: Optional[List[Tuple[sp.Expr, sp.Expr]]] = None,
) -> Tuple[str, List[Dict[str, str]]]:
    if kind == "matrix":
        return (
            "matrix",
            [
                {"id": "auto", "label": "Determinant, Rank & Inverse", "description": "Compute det(A), rank, trace, and inverse"},
                {"id": "determinant", "label": "Determinant", "description": "Exact symbolic determinant det(A)"},
                {"id": "inverse", "label": "Inverse Matrix", "description": "Compute A^(-1) when invertible"},
                {"id": "transpose", "label": "Transpose", "description": "Compute A^T"},
                {"id": "rank", "label": "Rank & Trace", "description": "Compute matrix rank and trace"},
                {"id": "eigenvalues", "label": "Eigenvalues & Eigenvectors", "description": "Characteristic polynomial and eigenpairs"},
                {"id": "trace", "label": "Trace", "description": "Sum of diagonal entries"},
                {"id": "rref", "label": "Reduced Row Echelon Form", "description": "Compute the reduced row echelon form"},
                {"id": "nullspace", "label": "Null Space", "description": "Basis for solutions of Ax = 0"},
                {"id": "columnspace", "label": "Column Space", "description": "Basis for the column space"},
                {"id": "rowspace", "label": "Row Space", "description": "Basis for the row space"},
                {"id": "charpoly", "label": "Characteristic Polynomial", "description": "Compute det(λI − A)"},
                {"id": "cofactor", "label": "Cofactor Matrix", "description": "Compute the cofactor matrix"},
            ],
        )

    if kind in ("vector", "vector_operation"):
        return (
            "vector",
            [
                {"id": "auto", "label": "Auto Vector Analysis", "description": "Compute vector norm/unit vector or pair operation"},
                {"id": "magnitude", "label": "Vector Magnitude", "description": "Euclidean norm ||v||"},
                {"id": "unit_vector", "label": "Unit Vector", "description": "Normalized direction vector v / ||v||"},
                {"id": "dot", "label": "Dot Product", "description": "Compute a · b"},
                {"id": "cross", "label": "Cross Product", "description": "Compute a × b in 3D"},
                {"id": "angle", "label": "Angle Between Vectors", "description": "Compute the angle in radians"},
                {"id": "projection", "label": "Projection", "description": "Project a onto b"},
                {"id": "add", "label": "Add Vectors", "description": "Compute a + b"},
                {"id": "subtract", "label": "Subtract Vectors", "description": "Compute a - b"},
            ],
        )

    if kind == "system":
        return (
            "system_of_equations",
            [
                {"id": "auto", "label": "Auto Solve System", "description": "Solve system symbolically"},
                {"id": "substitution", "label": "Substitution Method", "description": "Isolate variable and substitute"},
                {"id": "elimination", "label": "Elimination Method", "description": "Eliminate variables step-by-step"},
                {"id": "matrix", "label": "Matrix Method", "description": "Solve linear system via matrix representation"},
                {"id": "graph", "label": "Graph System", "description": "Plot equations on coordinate plane"},
            ],
        )

    if kind == "inequality":
        diff_i = (lhs - rhs) if (lhs is not None and rhs is not None) else sp.Integer(0)
        vars_i = extract_variables(diff_i)
        deg = 0
        if len(vars_i) == 1 and diff_i.is_polynomial(vars_i[0]):
            deg = int(sp.Poly(diff_i, vars_i[0]).degree())
        ptype = "quadratic_inequality" if deg == 2 else ("linear_inequality" if deg == 1 else "inequality")
        return (
            ptype,
            [
                {"id": "auto", "label": "Solve Inequality", "description": "Find solution set, intervals & number line"},
                {"id": "interval", "label": "Interval Notation", "description": "Express solution in interval form"},
                {"id": "graph", "label": "Graph Inequality", "description": "Visualize solution region"},
            ],
        )

    if kind == "equation":
        diff_expr = sp.expand(lhs - rhs) if (lhs is not None and rhs is not None) else sp.Integer(0)
        vars_found = extract_variables(diff_expr)
        ptype = "equation"
        ops: List[Dict[str, str]] = [
            {"id": "auto", "label": "Auto Solve Equation", "description": "Best exact algebraic solving strategy"},
            {"id": "solve", "label": "Direct Solve", "description": "Isolate target variable symbolically"},
        ]
        if len(vars_found) == 2 and diff_expr.is_polynomial(*vars_found):
            try:
                total_degree = sp.Poly(diff_expr, *vars_found).total_degree()
                if total_degree <= 1:
                    ptype = "linear_equation"
            except Exception:
                pass
        if len(vars_found) == 1:
            v = vars_found[0]
            if diff_expr.has(sp.log, sp.exp):
                ptype = "transcendental_equation"
            elif diff_expr.has(sp.sqrt) or any(p.exp.is_Rational and p.exp.q != 1 for p in diff_expr.atoms(sp.Pow)):
                ptype = "radical_equation"
            elif diff_expr.has(sp.Abs):
                ptype = "absolute_value_equation"
            elif diff_expr.has(sp.sin, sp.cos, sp.tan):
                ptype = "trigonometric_equation"
            elif diff_expr.is_polynomial(v):
                deg = int(sp.Poly(diff_expr, v).degree())
                if deg == 1:
                    ptype = "linear_equation"
                elif deg == 2:
                    ptype = "quadratic_equation"
                    ops.extend(
                        [
                            {"id": "factor", "label": "Factoring Method", "description": "Factor quadratic and apply zero-product rule"},
                            {"id": "quadratic_formula", "label": "Quadratic Formula", "description": "Apply (-b ± sqrt(b² - 4ac)) / (2a)"},
                            {"id": "complete_square", "label": "Complete the Square", "description": "Rewrite in completed-square form"},
                            {"id": "discriminant", "label": "Discriminant Analysis", "description": "Compute Δ = b² - 4ac and root nature"},
                        ]
                    )
                else:
                    ptype = "polynomial_equation"
                    ops.extend(
                        [
                            {"id": "factor", "label": "Factor & Solve", "description": "Factor polynomial and find roots"},
                            {"id": "roots", "label": "Find All Roots", "description": "Compute exact and numerical roots"},
                        ]
                    )
        if ptype == "linear_equation":
            ops.append({"id": "line_info", "label": "Slope & Intercepts", "description": "Compute slope and x/y intercepts when the relation is a line"})
        ops.append({"id": "graph", "label": "Graph Equation", "description": "Plot equation on coordinate plane"})
        return ptype, ops

    expr = lhs if lhs is not None else sp.Integer(0)
    vars_found = extract_variables(expr)
    lower_raw = raw_text.lower()

    if re.search(r"\bseq(?:uence)?\b", lower_raw):
        return (
            "sequence",
            [
                {"id": "auto", "label": "Analyze Sequence", "description": "Inspect terms, check arithmetic/geometric pattern & nth term"},
                {"id": "nth_term", "label": "General / nth Term", "description": "Provide nth-term formula when justified"},
                {"id": "sum_n", "label": "Sum of First n Terms", "description": "Evaluate finite partial sum S_n"},
            ],
        )

    if expr.has(sp.Limit, sp.Sum, sp.Integral):
        return (
            "calculus_expression",
            [
                {"id": "auto", "label": "Evaluate / Simplify", "description": "Evaluate limits, summations, and integrals"},
                {"id": "simplify", "label": "Simplify", "description": "Simplify resulting expression"},
                {"id": "graph", "label": "Graph", "description": "Plot expression if free variable exists"},
            ],
        )

    if expr.has(sp.log):
        return (
            "logarithmic_expression",
            [
                {"id": "auto", "label": "Simplify / Condense Log", "description": "Apply logarithm laws and evaluate"},
                {"id": "expand", "label": "Expand Logarithm", "description": "Expand products, quotients, and powers"},
                {"id": "domain_range", "label": "Domain & Range", "description": "Determine domain restrictions and range"},
                {"id": "graph", "label": "Graph Function", "description": "Plot logarithmic function"},
            ],
        )

    if expr.has(sp.sqrt) or any(p.exp.is_Rational and p.exp.q != 1 for p in expr.atoms(sp.Pow)):
        return (
            "radical_expression",
            [
                {"id": "auto", "label": "Simplify Radical", "description": "Simplify radicals, roots, and rational exponents"},
                {"id": "rationalize", "label": "Rationalize Denominator", "description": "Eliminate radicals from denominator"},
                {"id": "domain_range", "label": "Domain & Range", "description": "Determine domain and range"},
                {"id": "graph", "label": "Graph Function", "description": "Plot radical function"},
            ],
        )

    if expr.has(sp.I) or "complex" in lower_raw:
        return (
            "complex_number",
            [
                {"id": "auto", "label": "Simplify (a + bi)", "description": "Standard form, modulus, and conjugate"},
                {"id": "conjugate", "label": "Conjugate, Modulus & Polar", "description": "Compute conjugate, |z|, argument, and polar/trig form"},
            ],
        )

    _, den = sp.fraction(sp.together(expr))
    if den != 1 and den.has(*vars_found):
        rational_ops = [
            {"id": "auto", "label": "Simplify Rational", "description": "Factor, simplify & note restrictions"},
            {"id": "factor", "label": "Factor Numerator & Denominator", "description": "Factor rational components"},
            {"id": "domain_range", "label": "Domain & Range", "description": "Find domain restrictions and range"},
            {"id": "asymptotes", "label": "Find Asymptotes", "description": "Find vertical, horizontal, and slant asymptotes"},
            {"id": "graph", "label": "Graph Function", "description": "Graph the rational function"},
        ]
        if len(vars_found) == 1:
            try:
                numerator, denominator = sp.fraction(sp.together(expr))
                if sp.Poly(numerator, vars_found[0]) and sp.Poly(denominator, vars_found[0]):
                    rational_ops.insert(2, {"id": "poly_division", "label": "Polynomial Division", "description": "Compute quotient and remainder"})
            except Exception:
                pass
        return "rational_expression", rational_ops

    if len(vars_found) == 1:
        v = vars_found[0]
        if expr.is_polynomial(v):
            deg = int(sp.Poly(expr, v).degree())
            if deg == 2:
                return (
                    "quadratic_expression",
                    [
                        {"id": "auto", "label": "Auto Analyze Quadratic", "description": "Simplify, factor, and inspect structure"},
                        {"id": "factor", "label": "Factor", "description": "Factor quadratic expression"},
                        {"id": "complete_square", "label": "Complete the Square", "description": "Rewrite in vertex form a(x - h)² + k"},
                        {"id": "vertex", "label": "Find Vertex", "description": "Compute vertex (h, k)"},
                        {"id": "derivative", "label": f"Derivative (d/d{v.name})", "description": f"Differentiate with respect to {v.name}"},
                        {"id": "derivative2", "label": f"2nd Derivative (d²/d{v.name}²)", "description": f"Second derivative with respect to {v.name}"},
                        {"id": "integral", "label": f"Integral (∫ d{v.name})", "description": f"Indefinite integral with respect to {v.name}"},
                        {"id": "intercepts", "label": "Find Intercepts", "description": "Compute x-intercepts and y-intercept"},
                        {"id": "roots", "label": "Find Roots", "description": "Solve expression = 0"},
                        {"id": "domain_range", "label": "Domain & Range", "description": "Find domain and range"},
                        {"id": "expand", "label": "Expand", "description": "Expand into standard polynomial form"},
                        {"id": "simplify", "label": "Simplify", "description": "Simplify expression"},
                        {"id": "graph", "label": "Graph", "description": "Plot parabola"},
                    ],
                )
            elif deg == 1:
                return (
                    "linear_expression",
                    [
                        {"id": "auto", "label": "Simplify Linear", "description": "Simplify and analyze linear expression"},
                        {"id": "simplify", "label": "Simplify", "description": "Combine like terms"},
                        {"id": "derivative", "label": f"Derivative (d/d{v.name})", "description": f"Differentiate with respect to {v.name}"},
                        {"id": "integral", "label": f"Integral (∫ d{v.name})", "description": f"Indefinite integral with respect to {v.name}"},
                        {"id": "intercepts", "label": "Find Intercepts", "description": "Compute x and y intercepts"},
                        {"id": "domain_range", "label": "Domain & Range", "description": "Find domain and range"},
                        {"id": "graph", "label": "Graph", "description": "Plot linear function"},
                    ],
                )
            else:
                return (
                    "polynomial",
                    [
                        {"id": "auto", "label": "Simplify & Factor Polynomial", "description": "Simplify, factor, and inspect degree"},
                        {"id": "factor", "label": "Factor", "description": "Factor polynomial"},
                        {"id": "expand", "label": "Expand", "description": "Expand polynomial"},
                        {"id": "derivative", "label": f"Derivative (d/d{v.name})", "description": f"Differentiate with respect to {v.name}"},
                        {"id": "derivative2", "label": f"2nd Derivative (d²/d{v.name}²)", "description": f"Second derivative with respect to {v.name}"},
                        {"id": "integral", "label": f"Integral (∫ d{v.name})", "description": f"Indefinite integral with respect to {v.name}"},
                        {"id": "poly_info", "label": "Degree, Coefficients & Roots", "description": "Polynomial structure, remainder/factor checks"},
                        {"id": "roots", "label": "Find Roots", "description": "Solve P(x) = 0"},
                        {"id": "domain_range", "label": "Domain & Range", "description": "Find domain and range"},
                        {"id": "simplify", "label": "Simplify", "description": "Simplify polynomial"},
                        {"id": "graph", "label": "Graph", "description": "Plot polynomial"},
                    ],
                )

    ops = [
        {"id": "auto", "label": "Simplify", "description": "Simplify expression into exact form"},
        {"id": "expand", "label": "Expand", "description": "Expand products and powers"},
        {"id": "factor", "label": "Factor", "description": "Factor expression"},
    ]
    if len(vars_found) == 1:
        ops.extend(
            [
                {"id": "domain_range", "label": "Domain & Range", "description": "Find domain and range"},
                {"id": "asymptotes", "label": "Asymptotes", "description": "Vertical, horizontal, and slant asymptotes"},
                {"id": "graph", "label": "Graph", "description": "Plot function"},
            ]
        )
    if len(vars_found) >= 1:
        v_name = vars_found[0].name
        ops.extend(
            [
                {"id": "derivative", "label": f"Derivative (d/d{v_name})", "description": f"Differentiate with respect to {v_name}"},
                {"id": "derivative2", "label": f"2nd Derivative (d²/d{v_name}²)", "description": f"Second derivative with respect to {v_name}"},
                {"id": "integral", "label": f"Integral (∫ d{v_name})", "description": f"Compute indefinite integral with respect to {v_name}"},
            ]
        )
    return "algebraic_expression", ops


# ==============================================================================
# 5. SYMBOLIC SOLVER MODULES
# ==============================================================================

def solve_expression_op(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    primary_var = vars_found[0] if vars_found else None
    steps = []
    warnings = find_domain_restrictions(expr, primary_var)
    idx = 1

    steps.append(make_step(idx, "Original Expression", "Start with the parsed mathematical expression.", format_expr(expr, prec, frac_mode), format_latex(expr), rule="Input"))
    idx += 1

    if expr.has(sp.Limit, sp.Sum, sp.Integral):
        evaluated = sp.simplify(expr.doit())
        steps.append(
            make_step(
                idx,
                "Evaluate Calculus / Summation Operator",
                "Evaluate limits, summations, and integrals using symbolic rules.",
                format_expr(evaluated, prec, frac_mode),
                format_latex(evaluated),
                rule="Calculus Evaluation",
            )
        )
        ans_str = format_expr(evaluated, prec, frac_mode)
        if settings.get("answerMode") == "both" and not evaluated.free_symbols:
            try:
                approx = evaluated.evalf(prec)
                if str(approx) != ans_str:
                    ans_str = f"{ans_str} (≈ {approx})"
            except Exception:
                pass
        return {"final_answer": ans_str, "final_latex": format_latex(evaluated), "steps": steps, "warnings": warnings}

    if operation == "factor":
        factored = sp.factor(expr)
        steps.append(make_step(idx, "Factor Expression", "Extract common factors and apply algebraic factoring identities.", format_expr(factored, prec, frac_mode), format_latex(factored), rule="Factoring"))
        return {"final_answer": format_expr(factored, prec, frac_mode), "final_latex": format_latex(factored), "steps": steps, "warnings": warnings}

    if operation == "expand":
        expanded = sp.expand(expr)
        steps.append(make_step(idx, "Expand Expression", "Distribute multiplication across sums and expand integer powers.", format_expr(expanded, prec, frac_mode), format_latex(expanded), rule="Expansion"))
        return {"final_answer": format_expr(expanded, prec, frac_mode), "final_latex": format_latex(expanded), "steps": steps, "warnings": warnings}

    if operation.startswith("derivative"):
        diff_var = primary_var or sp.Symbol("x", real=True)
        order = 1
        if operation == "derivative2":
            order = 2
        elif operation == "derivative3":
            order = 3
        elif isinstance(settings.get("_deriv_order"), int) and settings.get("_deriv_order") >= 1:
            order = min(10, int(settings["_deriv_order"]))
        cur_expr = expr
        for k_ord in range(1, order + 1):
            cur_expr = sp.simplify(sp.diff(cur_expr, diff_var))
            steps.append(
                make_step(
                    idx,
                    f"Differentiate (Order {k_ord}) with respect to {diff_var.name}",
                    f"Apply differentiation rules for order-{k_ord} derivative with respect to {diff_var.name}.",
                    format_expr(cur_expr, prec, frac_mode),
                    fr"\frac{{d^{{{k_ord}}}}}{{d{diff_var.name}^{{{k_ord}}}}}\left({format_latex(expr)}\right) = {format_latex(cur_expr)}" if k_ord > 1 else fr"\frac{{d}}{{d{diff_var.name}}}\left({format_latex(expr)}\right) = {format_latex(cur_expr)}",
                    rule=f"Differentiation (Order {k_ord})",
                )
            )
            idx += 1
        deriv_expr = cur_expr
        ans_str = format_expr(deriv_expr, prec, frac_mode)
        if settings.get("answerMode") == "both" and not deriv_expr.free_symbols and deriv_expr.is_rational is not True:
            try:
                ans_str = f"{ans_str} (≈ {deriv_expr.evalf(prec)})"
            except Exception:
                pass
        return {"final_answer": ans_str, "final_latex": format_latex(deriv_expr), "steps": steps, "warnings": warnings}

    if operation == "integral":
        int_var = primary_var or sp.Symbol("x", real=True)
        integral_expr = sp.simplify(sp.integrate(expr, int_var))
        steps.append(
            make_step(
                idx,
                f"Indefinite Integral with respect to {int_var.name}",
                f"Find the antiderivative ∫ f({int_var.name}) d{int_var.name} + C.",
                f"{format_expr(integral_expr, prec, frac_mode)} + C",
                fr"\int \left({format_latex(expr)}\right)\,d{int_var.name} = {format_latex(integral_expr)} + C",
                rule="Integration",
            )
        )
        return {
            "final_answer": f"{format_expr(integral_expr, prec, frac_mode)} + C",
            "final_latex": fr"{format_latex(integral_expr)} + C",
            "steps": steps,
            "warnings": warnings,
        }

    if operation in ("complete_square", "vertex"):
        if primary_var is None or not expr.is_polynomial(primary_var) or sp.Poly(expr, primary_var).degree() != 2:
            raise MathEngineError(
                f"Operation '{operation}' requires a quadratic expression in one variable.",
                code="OPERATION_NOT_APPLICABLE",
            )
        poly = sp.Poly(expr, primary_var)
        a_c, b_c, _ = poly.all_coeffs()
        h_val = sp.simplify(-b_c / (2 * a_c))
        k_val = sp.simplify(expr.subs(primary_var, h_val))
        if operation == "complete_square":
            completed = sp.simplify(a_c * (primary_var - h_val) ** 2 + k_val)
            steps.append(make_step(idx, "Complete the Square", f"Convert into vertex form a({primary_var.name} - h)² + k with h = -b/(2a).", format_expr(completed, prec, frac_mode), format_latex(completed), rule="Completing the Square"))
            return {"final_answer": format_expr(completed, prec, frac_mode), "final_latex": format_latex(completed), "steps": steps, "warnings": warnings}
        ans_s = f"({format_expr(h_val, prec, frac_mode)}, {format_expr(k_val, prec, frac_mode)})"
        ans_l = fr"\left({format_latex(h_val)},\; {format_latex(k_val)}\right)"
        steps.append(make_step(idx, "Quadratic Vertex", "Compute vertex coordinates (h, k) where h = -b/(2a) and k = f(h).", ans_s, ans_l, rule="Vertex Formula"))
        return {"final_answer": ans_s, "final_latex": ans_l, "steps": steps, "warnings": warnings}

    if operation in ("intercepts", "roots"):
        if primary_var is None:
            raise MathEngineError(f"Operation '{operation}' requires at least one variable.", code="OPERATION_NOT_APPLICABLE")
        roots = sp.solve(sp.Eq(expr, 0), primary_var)
        if operation == "roots":
            ans_s = format_expr(roots, prec, frac_mode) if roots else "No symbolic roots found"
            ans_l = format_latex(roots) if roots else r"\text{None}"
            steps.append(make_step(idx, "Find Roots", f"Solve {format_expr(expr, prec, frac_mode)} = 0 for {primary_var.name}.", ans_s, ans_l, rule="Root Finding"))
            return {"final_answer": ans_s, "final_latex": ans_l, "steps": steps, "warnings": warnings}

        y_int = None
        try:
            y_int = sp.simplify(expr.subs(primary_var, 0))
        except Exception:
            y_int = None
        x_int_s = ", ".join(f"({format_expr(r, prec, frac_mode)}, 0)" for r in roots) if roots else "None"
        y_int_s = f"(0, {format_expr(y_int, prec, frac_mode)})" if (y_int is not None and y_int.is_finite) else "Undefined"
        ans_s = f"X-intercepts: {x_int_s} | Y-intercept: {y_int_s}"
        ans_l = fr"\text{{X-int: }}\,{format_latex(roots)},\;\;\text{{Y-int: }}\,{format_latex(y_int)}"
        steps.append(make_step(idx, "X & Y Intercepts", "Evaluate f(x) = 0 for x-intercepts and x = 0 for y-intercept.", ans_s, ans_l, rule="Intercepts"))
        return {"final_answer": ans_s, "final_latex": ans_l, "steps": steps, "warnings": warnings}

    if operation not in ("auto", "simplify", "graph"):
        raise MathEngineError(
            f"Operation '{operation}' is not supported for this expression.",
            code="UNSUPPORTED_OPERATION",
        )

    together_expr = sp.together(expr)
    if together_expr != expr:
        steps.append(make_step(idx, "Combine Terms", "Combine fractional terms over a common denominator.", format_expr(together_expr, prec, frac_mode), format_latex(together_expr), rule="Common Denominator"))
        idx += 1

    simplified = sp.simplify(together_expr)
    if simplified != together_expr:
        steps.append(make_step(idx, "Simplify Expression", "Apply algebraic identities, cancel common factors, and collect like terms.", format_expr(simplified, prec, frac_mode), format_latex(simplified), rule="Simplification"))
        idx += 1

    factored_form = sp.factor(simplified)
    if operation == "auto" and primary_var is not None and simplified.is_polynomial(primary_var):
        poly = sp.Poly(simplified, primary_var)
        if poly.degree() >= 2 and factored_form != simplified:
            steps.append(make_step(idx, "Factored Form", "Factor the simplified polynomial into irreducible factors.", format_expr(factored_form, prec, frac_mode), format_latex(factored_form), rule="Polynomial Factorization"))
            idx += 1

    final_text = format_expr(simplified, prec, frac_mode)
    if settings.get("answerMode") == "both" and not simplified.free_symbols and simplified.is_rational is not True:
        try:
            approx = simplified.evalf(prec)
            if str(approx) != final_text:
                final_text = f"{final_text} (≈ {approx})"
        except Exception:
            pass

    return {"final_answer": final_text, "final_latex": format_latex(simplified), "steps": steps, "warnings": warnings}


def analyze_polynomial(expr: sp.Expr, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else sp.Symbol("x", real=True)

    expanded = sp.expand(expr)
    factored = sp.factor(expanded)
    steps = [
        make_step(1, "Standard Form", "Expand and order terms by descending powers.", format_expr(expanded, prec, frac_mode), format_latex(expanded), rule="Polynomial Standard Form"),
        make_step(2, "Factored Form", "Factor polynomial over rationals.", format_expr(factored, prec, frac_mode), format_latex(factored), rule="Factoring"),
    ]
    warnings: List[str] = []
    if expanded.is_polynomial(var):
        poly = sp.Poly(expanded, var)
        deg = int(poly.degree())
        coeffs = [format_expr(c, prec, frac_mode) for c in poly.all_coeffs()]
        roots = sp.solve(sp.Eq(expanded, 0), var)
        rem_at_1 = sp.simplify(expanded.subs(var, 1))
        summary = f"Degree: {deg} | Coeffs: [{', '.join(coeffs)}] | Factored: {format_expr(factored, prec, frac_mode)} | Roots: {format_expr(roots, prec, frac_mode)} | P(1)={format_expr(rem_at_1, prec, frac_mode)}"
        steps.append(
            make_step(
                3,
                "Degree, Coefficients, Roots & Remainder Check",
                "Inspect degree, leading/all coefficients, roots, and remainder theorem value at x = 1.",
                summary,
                fr"\deg={deg},\; \text{{Roots: }}\,{format_latex(roots)},\; P(1)={format_latex(rem_at_1)}",
                rule="Polynomial Properties",
            )
        )
        return {"final_answer": summary, "final_latex": fr"\text{{Factored: }}\,{format_latex(factored)}", "steps": steps, "warnings": warnings}

    ans = format_expr(factored, prec, frac_mode)
    return {"final_answer": ans, "final_latex": format_latex(factored), "steps": steps, "warnings": warnings}


def analyze_fractions(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else None
    warnings = find_domain_restrictions(expr, var)

    together_e = sp.together(expr)
    num, den = sp.fraction(together_e)
    fact_num = sp.factor(num)
    fact_den = sp.factor(den)
    simplified = sp.simplify(together_e)

    if operation == "poly_division":
        if var is None:
            raise MathEngineError("Polynomial division requires one variable.", code="POLY_DIVISION_UNSUPPORTED")
        try:
            dividend = sp.Poly(num, var)
            divisor = sp.Poly(den, var)
            quotient, remainder = sp.div(dividend, divisor)
        except Exception as exc:
            raise MathEngineError("The numerator and denominator must be polynomials in the same variable.", code="POLY_DIVISION_UNSUPPORTED") from exc
        q_expr, r_expr = quotient.as_expr(), remainder.as_expr()
        steps = [
            make_step(1, "Dividend and Divisor", "Identify the numerator as the dividend and denominator as the divisor.",
                      f"({format_expr(num, prec, frac_mode)}) ÷ ({format_expr(den, prec, frac_mode)})",
                      fr"\frac{{{format_latex(num)}}}{{{format_latex(den)}}}", rule="Polynomial Division"),
            make_step(2, "Polynomial Quotient", "Perform polynomial long division to obtain the quotient.",
                      format_expr(q_expr, prec, frac_mode), format_latex(q_expr), rule="Quotient"),
            make_step(3, "Remainder", "Compute the remainder after subtracting divisor × quotient.",
                      format_expr(r_expr, prec, frac_mode), format_latex(r_expr), rule="Remainder"),
        ]
        answer = f"Quotient: {format_expr(q_expr, prec, frac_mode)} | Remainder: {format_expr(r_expr, prec, frac_mode)}"
        return {"final_answer": answer, "final_latex": fr"Q={format_latex(q_expr)},\;R={format_latex(r_expr)}", "steps": steps, "warnings": warnings}

    if operation == "factor":
        answer = f"Numerator: {format_expr(fact_num, prec, frac_mode)} | Denominator: {format_expr(fact_den, prec, frac_mode)}"
        steps = [
            make_step(1, "Factor Numerator", "Factor the numerator independently.", format_expr(fact_num, prec, frac_mode), format_latex(fact_num), rule="Numerator Factoring"),
            make_step(2, "Factor Denominator", "Factor the denominator independently.", format_expr(fact_den, prec, frac_mode), format_latex(fact_den), rule="Denominator Factoring"),
        ]
        return {"final_answer": answer, "final_latex": fr"\frac{{{format_latex(fact_num)}}}{{{format_latex(fact_den)}}}", "steps": steps, "warnings": warnings}

    orig_poles: List[sp.Expr] = []
    if var is not None and den != 1 and den.has(var):
        try:
            orig_poles = [r for r in sp.solve(sp.Eq(den, 0), var) if r.is_real or not r.free_symbols]
        except Exception:
            orig_poles = []
    _, simp_den = sp.fraction(sp.together(simplified))
    simp_poles: List[sp.Expr] = []
    if var is not None and simp_den != 1 and simp_den.has(var):
        try:
            simp_poles = [r for r in sp.solve(sp.Eq(simp_den, 0), var) if r.is_real or not r.free_symbols]
        except Exception:
            simp_poles = []
    removed_poles = [p for p in orig_poles if not any(sp.simplify(p - sp_p) == 0 for sp_p in simp_poles)]
    excl_note = ""
    excl_ltx = ""
    if removed_poles and var is not None:
        excl_parts = [f"{var.name} ≠ {format_expr(p, prec, frac_mode)}" for p in removed_poles]
        excl_ltx_parts = [fr"{var.name} \neq {format_latex(p)}" for p in removed_poles]
        excl_note = f"  ({', '.join(excl_parts)})"
        joined_ltx = r",\; ".join(excl_ltx_parts)
        excl_ltx = fr",\; \left({joined_ltx}\right)"

    steps = [
        make_step(1, "Common Denominator Form", "Combine terms into a single rational expression.", format_expr(together_e, prec, frac_mode), format_latex(together_e), rule="Together"),
        make_step(2, "Factor Numerator & Denominator", "Factor numerator and denominator to locate common factors.", f"({format_expr(fact_num, prec, frac_mode)}) / ({format_expr(fact_den, prec, frac_mode)})", fr"\frac{{{format_latex(fact_num)}}}{{{format_latex(fact_den)}}}", rule="Factoring"),
        make_step(3, "Simplified Rational Form", "Cancel common factors while retaining domain restrictions.", f"{format_expr(simplified, prec, frac_mode)}{excl_note}", f"{format_latex(simplified)}{excl_ltx}", rule="Cancellation"),
    ]
    return {"final_answer": f"{format_expr(simplified, prec, frac_mode)}{excl_note}", "final_latex": f"{format_latex(simplified)}{excl_ltx}", "steps": steps, "warnings": warnings}


def analyze_radicals(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else None
    warnings = find_domain_restrictions(expr, var)

    if operation == "rationalize":
        target = sp.radsimp(expr)
    else:
        target = sp.simplify(sp.powsimp(expr))

    steps = [
        make_step(1, "Original Radical Expression", "Inspect roots and rational exponents.", format_expr(expr, prec, frac_mode), format_latex(expr), rule="Input"),
        make_step(2, "Simplified / Rationalized Form", "Simplify radicals and apply exponent laws.", format_expr(target, prec, frac_mode), format_latex(target), rule="Radical Simplification"),
    ]
    ans = format_expr(target, prec, frac_mode)
    if settings.get("answerMode") == "both" and not target.free_symbols and target.is_rational is not True:
        try:
            ans = f"{ans} (≈ {target.evalf(prec)})"
        except Exception:
            pass
    return {"final_answer": ans, "final_latex": format_latex(target), "steps": steps, "warnings": warnings}


def analyze_logarithms(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else None
    warnings = find_domain_restrictions(expr, var)

    if operation == "expand":
        result_expr = sp.expand_log(expr, force=True)
        rule_name = "Logarithm Expansion"
    else:
        result_expr = sp.simplify(sp.logcombine(expr, force=True))
        rule_name = "Logarithm Simplification"

    steps = [
        make_step(1, "Original Logarithmic Form", "Inspect logarithmic terms and bases.", format_expr(expr, prec, frac_mode), format_latex(expr), rule="Input"),
        make_step(2, rule_name, "Apply product, quotient, and power rules of logarithms.", format_expr(result_expr, prec, frac_mode), format_latex(result_expr), rule=rule_name),
    ]
    ans = format_expr(result_expr, prec, frac_mode)
    if settings.get("answerMode") == "both" and not result_expr.free_symbols and result_expr.is_rational is not True:
        try:
            ans = f"{ans} (≈ {result_expr.evalf(prec)})"
        except Exception:
            pass
    return {"final_answer": ans, "final_latex": format_latex(result_expr), "steps": steps, "warnings": warnings}


def analyze_complex(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    expanded = sp.expand(expr)
    re_part = sp.simplify(sp.re(expanded))
    im_part = sp.simplify(sp.im(expanded))
    conj = sp.simplify(sp.conjugate(expanded))
    mod_val = sp.simplify(sp.Abs(expanded))
    arg_val = sp.simplify(sp.arg(expanded))

    steps = [
        make_step(1, "Standard Algebraic Form (a + bi)", "Expand and separate real and imaginary parts.", f"{format_expr(re_part, prec, frac_mode)} + ({format_expr(im_part, prec, frac_mode)})i", f"{format_latex(re_part)} + ({format_latex(im_part)})i", rule="Complex Standard Form"),
        make_step(2, "Conjugate, Modulus & Argument", "Compute conjugate z̄, modulus |z|, and argument arg(z).", fr"z̄ = {format_expr(conj, prec, frac_mode)}, |z| = {format_expr(mod_val, prec, frac_mode)}, arg(z) = {format_expr(arg_val, prec, frac_mode)}", fr"\bar{{z}} = {format_latex(conj)},\; |z| = {format_latex(mod_val)},\; \arg(z) = {format_latex(arg_val)}", rule="Polar & Conjugate"),
    ]

    if operation == "conjugate":
        ans = f"Conjugate: {format_expr(conj, prec, frac_mode)} | Modulus: {format_expr(mod_val, prec, frac_mode)} | Argument: {format_expr(arg_val, prec, frac_mode)} rad"
        ltx = fr"\bar{{z}} = {format_latex(conj)},\; |z| = {format_latex(mod_val)},\; \arg(z) = {format_latex(arg_val)}"
        return {"final_answer": ans, "final_latex": ltx, "steps": steps, "warnings": []}

    ans = format_expr(expanded, prec, frac_mode)
    return {"final_answer": ans, "final_latex": format_latex(expanded), "steps": steps, "warnings": []}


def solve_equation_op(lhs: sp.Expr, rhs: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    steps: List[Dict[str, Any]] = []
    warnings: List[str] = []
    idx = 1

    steps.append(make_step(idx, "Given Equation", "Start with the given algebraic equation.", f"{format_expr(lhs, prec, frac_mode)} = {format_expr(rhs, prec, frac_mode)}", f"{format_latex(lhs)} = {format_latex(rhs)}", rule="Given"))
    idx += 1

    diff = sp.simplify(lhs - rhs)
    vars_found = extract_variables(diff)

    if not vars_found:
        if diff == 0:
            steps.append(make_step(idx, "Identity", "Both sides are identically equal for all valid inputs.", "0 = 0", "0 = 0", rule="Identity"))
            return {"final_answer": "Identity (Infinitely many solutions)", "final_latex": r"\text{Infinitely many solutions}", "steps": steps, "warnings": []}
        steps.append(make_step(idx, "Contradiction", "Subtracting both sides yields a non-zero constant.", f"{format_expr(diff, prec, frac_mode)} = 0", f"{format_latex(diff)} = 0", rule="Contradiction"))
        return {"final_answer": "No solution (Contradiction)", "final_latex": r"\text{No solution}", "steps": steps, "warnings": []}

    target_var = vars_found[0]
    warnings.extend(find_domain_restrictions(lhs, target_var))
    warnings.extend(find_domain_restrictions(rhs, target_var))

    expanded_diff = sp.expand(diff)
    if expanded_diff != diff:
        steps.append(make_step(idx, "Standard Form", "Move all terms to one side and expand.", f"{format_expr(expanded_diff, prec, frac_mode)} = 0", f"{format_latex(expanded_diff)} = 0", rule="Standard Form"))
        idx += 1

    if len(vars_found) == 1 and expanded_diff.is_polynomial(target_var):
        poly = sp.Poly(expanded_diff, target_var)
        if poly.degree() == 1:
            a_linear, b_linear = poly.all_coeffs()
            isolated = sp.simplify(-b_linear / a_linear)
            steps.append(make_step(
                idx, "Collect and Isolate the Variable",
                "Collect the variable terms on one side, constants on the other, then divide by the coefficient.",
                f"{target_var.name} = {format_expr(isolated, prec, frac_mode)}",
                fr"{target_var.name} = {format_latex(isolated)}", rule="Linear Equation"
            ))
            idx += 1
        elif poly.degree() == 2:
            a_c, b_c, c_c = poly.all_coeffs()
            disc = sp.simplify(b_c**2 - 4 * a_c * c_c)

            if operation == "discriminant":
                if disc.is_positive is True:
                    nature = "Two distinct real roots"
                elif disc.is_zero is True:
                    nature = "One repeated real root"
                elif disc.is_negative is True:
                    nature = "Two complex conjugate roots"
                else:
                    nature = "Root type depends on parameter values"
                ans = f"Δ = {format_expr(disc, prec, frac_mode)} ({nature})"
                steps.append(make_step(idx, "Discriminant Δ = b² - 4ac", fr"a={format_expr(a_c)}, b={format_expr(b_c)}, c={format_expr(c_c)}", ans, fr"\Delta = {format_latex(disc)}", rule="Discriminant"))
                return {"final_answer": ans, "final_latex": fr"\Delta = {format_latex(disc)}", "steps": steps, "warnings": warnings}

            if operation == "quadratic_formula":
                steps.append(make_step(
                    idx, "Compute the Discriminant",
                    "Evaluate Δ = b² - 4ac using the equation's coefficients.",
                    f"Δ = {format_expr(disc, prec, frac_mode)}",
                    fr"\Delta = {format_latex(disc)}", rule="Discriminant"
                ))
                idx += 1
                steps.append(make_step(idx, "Quadratic Formula Setup", fr"Coefficients: a = {format_expr(a_c)}, b = {format_expr(b_c)}, c = {format_expr(c_c)}, Δ = {format_expr(disc)}.", fr"{target_var.name} = (-b ± √Δ) / (2a)", fr"{target_var.name} = \frac{{-b \pm \sqrt{{\Delta}}}}{{2a}}", rule="Quadratic Formula"))
                idx += 1
            elif operation == "complete_square":
                h_val = sp.simplify(-b_c / (2 * a_c))
                k_val = sp.simplify(expanded_diff.subs(target_var, h_val))
                steps.append(make_step(idx, "Complete the Square", "Rewrite in completed-square form before isolating variable.", f"{format_expr(a_c * (target_var - h_val)**2 + k_val, prec, frac_mode)} = 0", f"{format_latex(a_c * (target_var - h_val)**2 + k_val)} = 0", rule="Completing the Square"))
                idx += 1
            elif operation == "factor":
                fact_q = sp.factor(expanded_diff)
                steps.append(make_step(idx, "Factoring Method", "Factor the quadratic expression and apply the zero-product property.", f"{format_expr(fact_q, prec, frac_mode)} = 0", f"{format_latex(fact_q)} = 0", rule="Factoring"))
                idx += 1

    raw_solutions = sp.solve(sp.Eq(lhs, rhs), target_var)
    if not raw_solutions:
        steps.append(make_step(idx, "No Solution", fr"No solution found for {target_var.name}.", "No solution", r"\text{No solution}", rule="Solve"))
        return {"final_answer": "No solution", "final_latex": r"\text{No solution}", "steps": steps, "warnings": warnings}

    valid_sols: List[sp.Expr] = []
    for sol in raw_solutions:
        try:
            l_val = sp.simplify(lhs.subs(target_var, sol))
            r_val = sp.simplify(rhs.subs(target_var, sol))
            if l_val.has(sp.zoo, sp.nan, sp.oo) or r_val.has(sp.zoo, sp.nan, sp.oo):
                warnings.append(f"Rejected {target_var.name} = {format_expr(sol)} (undefined / division by zero).")
                continue
            if (lhs.has(sp.sqrt) or rhs.has(sp.sqrt)) and l_val.is_real and r_val.is_real:
                if sp.simplify(l_val - r_val) != 0:
                    warnings.append(f"Rejected extraneous root {target_var.name} = {format_expr(sol)}.")
                    continue
            valid_sols.append(sol)
        except Exception:
            valid_sols.append(sol)

    if not valid_sols:
        steps.append(make_step(idx, "Extraneous Roots Removed", "All candidate roots failed domain or substitution checks.", "No valid solution", r"\text{No valid solution}", rule="Domain Verification"))
        return {"final_answer": "No valid solution", "final_latex": r"\text{No valid solution}", "steps": steps, "warnings": warnings}

    parts = [f"{target_var.name} = {format_expr(s, prec, frac_mode)}" for s in valid_sols]
    ltx_parts = [f"{target_var.name} = {format_latex(s)}" for s in valid_sols]

    if settings.get("answerMode") == "both":
        approx_notes = []
        for s in valid_sols:
            if s.free_symbols or s.is_rational is True:
                continue
            try:
                ev = s.evalf(prec)
                if str(ev) != format_expr(s, prec, frac_mode):
                    approx_notes.append(f"{target_var.name} ≈ {ev}")
            except Exception:
                pass
        if approx_notes:
            parts.append(f"({', '.join(approx_notes)})")

    final_ans = ", ".join(parts)
    final_ltx = r",\; ".join(ltx_parts)

    steps.append(make_step(idx, f"Solve for {target_var.name}", "Isolate the variable and validate solutions.", final_ans, final_ltx, rule="Solution"))
    idx += 1

    if settings.get("showVerification", True):
        sample = valid_sols[0]
        steps.append(
            make_step(
                idx,
                "Verification by Substitution",
                f"Substitute {target_var.name} = {format_expr(sample, prec, frac_mode)} back into both sides.",
                f"LHS = {format_expr(sp.simplify(lhs.subs(target_var, sample)), prec, frac_mode)}, RHS = {format_expr(sp.simplify(rhs.subs(target_var, sample)), prec, frac_mode)}",
                fr"\text{{Verified at }}\,{target_var.name} = {format_latex(sample)}",
                rule="Verification",
            )
        )

    return {"final_answer": final_ans, "final_latex": final_ltx, "steps": steps, "warnings": warnings}


def solve_inequality_op(lhs: sp.Expr, rhs: sp.Expr, rel_op: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    diff = sp.simplify(lhs - rhs)
    vars_found = extract_variables(diff)
    target_var = vars_found[0] if vars_found else sp.Symbol("x", real=True)

    rel_map = {
        "<": sp.Lt(lhs, rhs),
        "<=": sp.Le(lhs, rhs),
        ">": sp.Gt(lhs, rhs),
        ">=": sp.Ge(lhs, rhs),
        "!=": sp.Ne(lhs, rhs),
    }
    relational = rel_map.get(rel_op, sp.Gt(lhs, rhs))
    warnings = find_domain_restrictions(diff, target_var)

    steps = [
        make_step(1, "Given Inequality", "Write inequality in standard form.", f"{format_expr(lhs, prec, frac_mode)} {rel_op} {format_expr(rhs, prec, frac_mode)}", format_latex(relational), rule="Given"),
        make_step(2, "Move Terms to One Side", "Subtract RHS from LHS while preserving inequality direction.", f"{format_expr(diff, prec, frac_mode)} {rel_op} 0", f"{format_latex(diff)} {rel_op} 0", rule="Inequality Standard Form"),
    ]

    try:
        sol_set = sp.solve_univariate_inequality(relational, target_var, relational=False)
    except Exception:
        sol_set = reduce_inequalities([relational], target_var)
    ans_str = format_expr(sol_set, prec, frac_mode)
    ans_ltx = format_latex(sol_set)

    steps.append(make_step(3, "Solution Set & Interval Notation", "Determine valid intervals/boundaries over real numbers.", ans_str, ans_ltx, rule="Interval Solution"))
    return {"final_answer": ans_str, "final_latex": ans_ltx, "steps": steps, "warnings": warnings}


def solve_system_op(equations: List[Tuple[sp.Expr, sp.Expr]], operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    eq_exprs = [sp.expand(l - r) for l, r in equations]
    eq_objs = [sp.Eq(e, 0) for e in eq_exprs]

    all_vars: List[sp.Symbol] = []
    seen = set()
    for expr in eq_exprs:
        for symbol in extract_variables(expr):
            if symbol.name not in seen:
                seen.add(symbol.name)
                all_vars.append(symbol)

    steps: List[Dict[str, Any]] = []
    for i, (lhs, rhs) in enumerate(equations, start=1):
        steps.append(make_step(
            i, f"Equation {i}", "Write the equation in the given system.",
            f"{format_expr(lhs, prec, frac_mode)} = {format_expr(rhs, prec, frac_mode)}",
            f"{format_latex(lhs)} = {format_latex(rhs)}", rule="System Setup"
        ))
    step_num = len(steps) + 1
    warnings: List[str] = []
    solutions: List[Dict[sp.Symbol, sp.Expr]] = []
    if operation == "substitution" and not (len(equations) == 2 and len(all_vars) == 2):
        warnings.append("Explicit substitution procedure is implemented for two-equation, two-variable systems; symbolic solver used.")
    if operation == "elimination" and not (len(equations) == 2 and len(all_vars) == 2):
        warnings.append("Explicit elimination procedure is implemented for two-equation, two-variable linear systems; symbolic solver used.")

    if not all_vars:
        if all(sp.simplify(e) == 0 for e in eq_exprs):
            return {
                "final_answer": "All equations are identities; infinitely many solutions.",
                "final_latex": r"\text{Infinitely many solutions}",
                "steps": steps + [make_step(step_num, "Identity System", "Every equation is true.", "0 = 0", "0 = 0")],
                "warnings": warnings,
            }
        return {
            "final_answer": "No solution",
            "final_latex": r"\text{No solution}",
            "steps": steps + [make_step(step_num, "Contradiction", "The constant equations are inconsistent.", "Contradiction", r"\text{No solution}")],
            "warnings": ["System has no common solution."],
        }

    if operation == "substitution" and len(equations) == 2 and len(all_vars) == 2:
        x, y = all_vars
        isolated = None
        isolated_var = None
        remaining_var = None
        for candidate, other in ((x, y), (y, x)):
            candidates = sp.solve(sp.Eq(eq_exprs[0], 0), candidate)
            candidates = [c for c in candidates if not c.has(candidate)]
            if candidates:
                isolated_var, remaining_var, isolated = candidate, other, candidates[0]
                break
        if isolated is not None:
            steps.append(make_step(
                step_num, "Isolate a Variable",
                f"Solve the first equation for {isolated_var}.",
                f"{isolated_var} = {format_expr(isolated, prec, frac_mode)}",
                f"{isolated_var} = {format_latex(isolated)}", rule="Substitution"
            ))
            step_num += 1
            substituted = sp.simplify(eq_exprs[1].subs(isolated_var, isolated))
            steps.append(make_step(
                step_num, "Substitute into the Second Equation",
                f"Replace {isolated_var} in the second equation with the isolated expression.",
                f"{format_expr(substituted, prec, frac_mode)} = 0",
                f"{format_latex(substituted)} = 0", rule="Substitution"
            ))
            step_num += 1
            remaining_solutions = sp.solve(sp.Eq(substituted, 0), remaining_var)
            for value in remaining_solutions:
                other_value = sp.simplify(isolated.subs(remaining_var, value))
                solutions.append({isolated_var: other_value, remaining_var: value})
            if solutions:
                steps.append(make_step(
                    step_num, "Back-Substitute",
                    f"Substitute each value of {remaining_var} into the isolated expression.",
                    "; ".join(
                        f"{isolated_var} = {format_expr(s[isolated_var], prec, frac_mode)}, {remaining_var} = {format_expr(s[remaining_var], prec, frac_mode)}"
                        for s in solutions
                    ),
                    r"\text{Back-substitution}", rule="Back Substitution"
                ))
                step_num += 1
        else:
            warnings.append("Substitution could not isolate a variable directly; symbolic solver used.")

    elif operation == "elimination" and len(equations) == 2 and len(all_vars) == 2:
        x, y = all_vars
        try:
            A, _ = sp.linear_eq_to_matrix(eq_exprs, [x, y])
            a1, b1 = A[0, 0], A[0, 1]
            a2, b2 = A[1, 0], A[1, 1]
            if b1 != 0 or b2 != 0:
                combined = sp.simplify(eq_exprs[0] * b2 - eq_exprs[1] * b1)
                steps.append(make_step(
                    step_num, "Eliminate a Variable",
                    f"Multiply the first equation by {format_expr(b2)} and the second by {format_expr(b1)}, then subtract to eliminate {y}.",
                    f"{format_expr(combined)} = 0",
                    f"{format_latex(combined)} = 0", rule="Elimination"
                ))
                step_num += 1
                x_solutions = sp.solve(sp.Eq(combined, 0), x)
                for xv in x_solutions:
                    y_solutions = sp.solve(sp.Eq(eq_exprs[0].subs(x, xv), 0), y)
                    for yv in y_solutions:
                        solutions.append({x: sp.simplify(xv), y: sp.simplify(yv)})
            else:
                combined = sp.simplify(eq_exprs[0] * a2 - eq_exprs[1] * a1)
                steps.append(make_step(
                    step_num, "Eliminate a Variable",
                    f"Combine the equations to eliminate {x}.",
                    f"{format_expr(combined)} = 0",
                    f"{format_latex(combined)} = 0", rule="Elimination"
                ))
                step_num += 1
                y_solutions = sp.solve(sp.Eq(combined, 0), y)
                for yv in y_solutions:
                    x_solutions = sp.solve(sp.Eq(eq_exprs[0].subs(y, yv), 0), x)
                    for xv in x_solutions:
                        solutions.append({x: sp.simplify(xv), y: sp.simplify(yv)})
        except Exception:
            warnings.append("Elimination applies directly to two-variable linear systems; symbolic solver used.")

    elif operation in ("matrix", "matrix_method"):
        try:
            A, b = sp.linear_eq_to_matrix(eq_exprs, all_vars)
            augmented = A.row_join(b)
            rref_matrix, pivots = augmented.rref()
            steps.append(make_step(
                step_num, "Augmented Matrix and RREF",
                "Build [A | b] and reduce it to reduced row-echelon form.",
                format_expr(rref_matrix, prec, frac_mode),
                format_latex(rref_matrix), rule="Matrix RREF"
            ))
            step_num += 1
            if len(pivots) < len(all_vars):
                warnings.append("System may have free variables or be inconsistent; inspect the RREF matrix.")
        except Exception:
            warnings.append("Matrix method applies directly to linear systems; symbolic solver used.")

    if not solutions:
        try:
            raw_solutions = sp.solve(eq_objs, all_vars, dict=True)
            solutions = [{k: sp.simplify(v) for k, v in item.items()} for item in raw_solutions]
        except Exception as exc:
            raise MathEngineError(f"Unable to solve this system: {exc}", code="SYSTEM_SOLVE_ERROR") from exc

    if not solutions:
        try:
            linear_set = sp.linsolve(eq_exprs, all_vars)
            if linear_set is sp.EmptySet or linear_set == sp.EmptySet:
                answer = "No solution"
                latex_answer = r"\text{No solution}"
                warnings.append("System has no common solution.")
            else:
                answer = format_expr(list(linear_set), prec, frac_mode)
                latex_answer = format_latex(list(linear_set))
        except Exception:
            answer = "No solution found"
            latex_answer = r"\text{No solution found}"
    else:
        formatted = []
        latex_branches = []
        for solution in solutions:
            free_variables = [symbol for symbol in all_vars if symbol not in solution]
            if free_variables:
                warnings.append("Free variable(s): " + ", ".join(symbol.name for symbol in free_variables) + ".")
            formatted.append(", ".join(
                f"{symbol.name} = {format_expr(solution[symbol], prec, frac_mode)}"
                for symbol in all_vars if symbol in solution
            ))
            latex_branches.append(",\\; ".join(
                f"{symbol.name} = {format_latex(solution[symbol])}"
                for symbol in all_vars if symbol in solution
            ))
        answer = " ; ".join(item for item in formatted if item) or "Infinitely many solutions"
        latex_answer = r"\;\text{or}\;".join(item for item in latex_branches if item) or r"\text{Infinitely many solutions}"

    method_title = {
        "substitution": "Substitution Method",
        "elimination": "Elimination Method",
        "matrix": "Matrix Method",
    }.get(operation, "Symbolic System Solution")
    steps.append(make_step(
        step_num, method_title,
        "Result obtained via symbolic system solver.",
        answer, latex_answer, rule=method_title
    ))
    return {"final_answer": answer, "final_latex": latex_answer, "steps": steps, "warnings": warnings}


def analyze_function_op(expr: sp.Expr, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else sp.Symbol("x", real=True)
    warnings = find_domain_restrictions(expr, var)

    try:
        dom = continuous_domain(expr, var, sp.S.Reals)
    except Exception as exc:
        raise MathEngineError(
            "Exact real domain could not be determined symbolically by backend.",
            code="UNSUPPORTED_OPERATION",
        ) from exc
    try:
        rng = function_range(expr, var, dom)
        if rng is sp.S.UniversalSet:
            raise ValueError("UniversalSet")
    except Exception as exc:
        raise MathEngineError(
            "Exact real range could not be determined symbolically by backend.",
            code="UNSUPPORTED_OPERATION",
        ) from exc

    ans = f"Domain: {format_expr(dom, prec, frac_mode)} | Range: {format_expr(rng, prec, frac_mode)}"
    ltx = fr"\text{{Domain: }}\,{format_latex(dom)},\;\;\text{{Range: }}\,{format_latex(rng)}"
    steps = [
        make_step(1, "Function Expression", f"Analyze f({var.name}) over real values.", format_expr(expr, prec, frac_mode), format_latex(expr), rule="Function"),
        make_step(2, "Domain & Range", "Compute continuous real domain and corresponding range.", ans, ltx, rule="Domain & Range"),
    ]
    return {"final_answer": ans, "final_latex": ltx, "steps": steps, "warnings": warnings}


def analyze_asymptotes(expr: sp.Expr, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    vars_found = extract_variables(expr)
    var = vars_found[0] if vars_found else sp.Symbol("x", real=True)

    _, den = sp.fraction(sp.together(expr))
    v_asy = []
    if den != 1 and den.has(var):
        for r in sp.solve(sp.Eq(den, 0), var):
            if r.is_real:
                v_asy.append(f"{var.name} = {format_expr(r, prec, frac_mode)}")

    try:
        lim_pos = sp.limit(expr, var, sp.oo)
        lim_neg = sp.limit(expr, var, -sp.oo)
    except Exception:
        lim_pos = lim_neg = sp.nan
    h_asy = []
    if lim_pos.is_finite and lim_pos.is_real:
        h_asy.append(f"y = {format_expr(lim_pos, prec, frac_mode)} (as {var.name} -> +∞)")
    if lim_neg.is_finite and lim_neg.is_real and lim_neg != lim_pos:
        h_asy.append(f"y = {format_expr(lim_neg, prec, frac_mode)} (as {var.name} -> -∞)")
    slant = []
    try:
        numerator, denominator = sp.fraction(sp.together(expr))
        numerator_poly, denominator_poly = sp.Poly(numerator, var), sp.Poly(denominator, var)
        if numerator_poly.degree() == denominator_poly.degree() + 1:
            quotient, _ = sp.div(numerator_poly, denominator_poly)
            slant.append(f"y = {format_expr(quotient.as_expr(), prec, frac_mode)}")
    except Exception:
        pass

    ans = f"Vertical: {', '.join(v_asy) if v_asy else 'None'} | Horizontal/Limits: {', '.join(h_asy) if h_asy else 'None'} | Slant: {', '.join(slant) if slant else 'None'}"
    vertical_latex = ", ".join(v_asy) if v_asy else r"\text{None}"
    horizontal_latex = ", ".join(h_asy) if h_asy else r"\text{None}"
    slant_latex = ", ".join(slant) if slant else r"\text{None}"
    ltx = fr"\text{{Vertical: }}\,{vertical_latex},\;\;\text{{Horizontal: }}\,{horizontal_latex},\;\;\text{{Slant: }}\,{slant_latex}"
    steps = [
        make_step(1, "Vertical Asymptotes", "Find real denominator zeros where limit diverges.", ", ".join(v_asy) if v_asy else "None", format_latex(v_asy) if v_asy else r"\text{None}", rule="Vertical Asymptotes"),
        make_step(2, "Horizontal & Slant Asymptotes", "Evaluate limits as variable approaches ±∞ and check degree difference.", ans, ltx, rule="End Behavior"),
    ]
    return {"final_answer": ans, "final_latex": ltx, "steps": steps, "warnings": []}


def analyze_line_op(lhs: sp.Expr, rhs: sp.Expr, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    x_sym = ALLOWED_SYMBOLS["x"]
    y_sym = ALLOWED_SYMBOLS["y"]
    relation = sp.Eq(lhs, rhs)
    given = f"{format_expr(lhs, prec, frac_mode)} = {format_expr(rhs, prec, frac_mode)}"
    steps = [make_step(1, "Given Line", "Start with the supplied linear relation.",
                       given, f"{format_latex(lhs)} = {format_latex(rhs)}", rule="Line Analysis")]
    try:
        y_forms = sp.solve(relation, y_sym)
    except Exception:
        y_forms = []
    if y_forms:
        y_expr = sp.simplify(y_forms[0])
        slope = sp.simplify(sp.diff(y_expr, x_sym))
        y_intercept = sp.simplify(y_expr.subs(x_sym, 0))
        x_intercepts = sp.solve(sp.Eq(y_expr, 0), x_sym)
        answer = (
            f"Slope: {format_expr(slope, prec, frac_mode)} | "
            f"Y-intercept: (0, {format_expr(y_intercept, prec, frac_mode)}) | "
            f"X-intercepts: {format_expr(x_intercepts, prec, frac_mode)}"
        )
        latex_answer = fr"m={format_latex(slope)},\; y(0)={format_latex(y_intercept)},\; x\text{{-intercepts}}={format_latex(x_intercepts)}"
        steps.append(make_step(2, "Slope and Y-intercept", "Rewrite as y = mx + b; differentiate with respect to x and evaluate at x = 0.",
                               f"y = {format_expr(y_expr, prec, frac_mode)}; m = {format_expr(slope, prec, frac_mode)}; b = {format_expr(y_intercept, prec, frac_mode)}",
                               fr"y={format_latex(y_expr)},\;m={format_latex(slope)},\;b={format_latex(y_intercept)}", rule="Slope-Intercept Form"))
        steps.append(make_step(3, "X-intercepts", "Set y equal to zero and solve for x.",
                               format_expr(x_intercepts, prec, frac_mode), format_latex(x_intercepts), rule="Intercepts"))
        return {"final_answer": answer, "final_latex": latex_answer, "steps": steps, "warnings": []}

    try:
        x_forms = sp.solve(relation, x_sym)
    except Exception:
        x_forms = []
    if x_forms:
        x_value = sp.simplify(x_forms[0])
        answer = f"Vertical line: x = {format_expr(x_value, prec, frac_mode)} | Slope: undefined | Y-intercept: none"
        latex_answer = fr"x={format_latex(x_value)},\;\text{{slope undefined}}"
        steps.append(make_step(2, "Vertical Line", "Solve for x. A vertical line has undefined slope and does not cross the y-axis unless x = 0.",
                               answer, latex_answer, rule="Vertical Line"))
        return {"final_answer": answer, "final_latex": latex_answer, "steps": steps, "warnings": []}

    raise MathEngineError("Slope and intercept analysis could not determine a line from this equation.", code="LINE_ANALYSIS_UNSUPPORTED")


def analyze_sequence(expr: sp.Expr, operation: str, settings: Dict[str, Any], raw_text: str = "") -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    n_sym = sp.Symbol("n", integer=True, positive=True)
    seq_expr = expr.subs(sp.Symbol("n"), n_sym)
    terms = [sp.simplify(seq_expr.subs(n_sym, k)) for k in range(1, 7)]
    diffs = [sp.simplify(terms[i + 1] - terms[i]) for i in range(len(terms) - 1)]
    ratios = [
        sp.simplify(terms[i + 1] / terms[i]) if terms[i] != 0 else sp.nan
        for i in range(len(terms) - 1)
    ]
    is_arith = all(sp.simplify(d - diffs[0]) == 0 for d in diffs[1:])
    is_geo = all(r != sp.nan and sp.simplify(r - ratios[0]) == 0 for r in ratios[1:])
    first = terms[0]
    common_diff = diffs[0] if is_arith else None
    common_ratio = ratios[0] if is_geo else None

    warnings = [
        "Pattern detection on sample terms (n = 1..6) is heuristic unless a closed-form expression in n is given or proven directly."
    ]

    if operation in ("sum", "partial_sum", "sum_n"):
        k = sp.Symbol("k", integer=True, positive=True)
        n_match = re.search(r"\b(?:first|to|n\s*=)\s*(\d+)\b", raw_text.lower())
        if n_match:
            upper_bound = sp.Integer(int(n_match.group(1)))
            total = sp.simplify(sp.summation(seq_expr.subs(n_sym, k), (k, 1, upper_bound)))
            ans = f"Finite partial sum S_{upper_bound} = {format_expr(total, prec, frac_mode)}"
            steps = [
                make_step(1, "Sequence Terms (n=1..6)", "Evaluate initial terms.", format_expr(terms, prec, frac_mode), format_latex(terms), rule="Terms"),
                make_step(2, f"Finite Partial Sum S_{upper_bound}", f"Sum terms from k = 1 to {upper_bound}.", ans, format_latex(total), rule="Finite Summation"),
            ]
        elif "oo" in raw_text.lower() or "inf" in raw_text.lower():
            total = sp.simplify(sp.summation(seq_expr.subs(n_sym, k), (k, 1, sp.oo)))
            conv_note = "Convergent" if total.is_finite else "Divergent or conditionally/non-convergent"
            warnings.append(f"Infinite series check: {conv_note}.")
            ans = f"Infinite series sum = {format_expr(total, prec, frac_mode)} ({conv_note})"
            steps = [
                make_step(1, "Sequence Terms (n=1..6)", "Evaluate initial terms.", format_expr(terms, prec, frac_mode), format_latex(terms), rule="Terms"),
                make_step(2, "Symbolic Partial Sum S_n", "Evaluate symbolic sum from k = 1 to n.", ans, format_latex(total), rule="Symbolic Summation"),
            ]
        return {"final_answer": ans, "final_latex": format_latex(total), "steps": steps, "warnings": warnings}

    details: List[str] = []
    steps = [
        make_step(
            1,
            "Sampled Sequence Terms (n = 1..6)",
            "Evaluate the first six terms and inspect consecutive differences and ratios.",
            format_expr(terms, prec, frac_mode),
            format_latex(terms),
            rule="Heuristic Term Sampling",
        )
    ]

    if is_arith and common_diff is not None:
        nth_arith = sp.simplify(first + (n_sym - 1) * common_diff)
        is_exact_match = sp.simplify(sp.expand(seq_expr) - sp.expand(nth_arith)) == 0
        tag = "Proven closed form" if is_exact_match else "Heuristic pattern from n=1..6"
        details.append(f"Arithmetic ({tag}): d = {format_expr(common_diff, prec, frac_mode)}, a_n = {format_expr(nth_arith, prec, frac_mode)}")
        steps.append(make_step(len(steps) + 1, f"Arithmetic Pattern ({tag})", "Constant consecutive difference d across n = 1..6.", f"d = {format_expr(common_diff, prec, frac_mode)}, a_n = {format_expr(nth_arith, prec, frac_mode)}", format_latex(nth_arith), rule=tag))

    if is_geo and common_ratio is not None:
        nth_geo = sp.simplify(first * common_ratio ** (n_sym - 1))
        is_exact_match = sp.simplify(sp.expand(seq_expr) - sp.expand(nth_geo)) == 0
        tag = "Proven closed form" if is_exact_match else "Heuristic pattern from n=1..6"
        details.append(f"Geometric ({tag}): r = {format_expr(common_ratio, prec, frac_mode)}, a_n = {format_expr(nth_geo, prec, frac_mode)}")
        steps.append(make_step(len(steps) + 1, f"Geometric Pattern ({tag})", "Constant consecutive ratio r across n = 1..6.", f"r = {format_expr(common_ratio, prec, frac_mode)}, a_n = {format_expr(nth_geo, prec, frac_mode)}", format_latex(nth_geo), rule=tag))

    if not details:
        if operation == "nth_term":
            warnings.append("No constant arithmetic difference or geometric ratio was found on n = 1..6; returning the given term expression without inventing a formula.")
        details.append(f"Given term expression: a_n = {format_expr(seq_expr, prec, frac_mode)} (no constant first difference or ratio on n = 1..6)")

    ans = f"Terms (n=1..6): {format_expr(terms, prec, frac_mode)} | " + " | ".join(details)
    return {"final_answer": ans, "final_latex": format_latex(terms), "steps": steps, "warnings": warnings}


def analyze_matrix_op(mat: sp.Matrix, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    rows, cols = mat.rows, mat.cols
    steps = [make_step(1, "Input Matrix", f"Dimensions: {rows}x{cols}", format_expr(mat, prec, frac_mode), format_latex(mat), rule="Matrix Input")]
    warnings: List[str] = []

    if operation == "rref":
        reduced, pivots = mat.rref()
        ans = format_expr(reduced, prec, frac_mode) + f" | Pivot columns: {list(pivots)}"
        steps.append(make_step(2, "Reduced Row Echelon Form", "Apply elementary row operations until each pivot is 1 and is the only nonzero entry in its column.", ans, format_latex(reduced), rule="Gauss-Jordan Elimination"))
        return {"final_answer": ans, "final_latex": format_latex(reduced), "steps": steps, "warnings": warnings}

    if operation in ("nullspace", "columnspace", "rowspace"):
        basis = {"nullspace": mat.nullspace, "columnspace": mat.columnspace, "rowspace": mat.rowspace}[operation]()
        label = {"nullspace": "Null-space basis", "columnspace": "Column-space basis", "rowspace": "Row-space basis"}[operation]
        ans = f"{label}: {format_expr(basis, prec, frac_mode)}" if basis else f"{label}: {{}}"
        steps.append(make_step(2, label, "Determine a basis using exact symbolic linear algebra.", ans, format_latex(basis), rule="Vector Space Basis"))
        return {"final_answer": ans, "final_latex": format_latex(basis), "steps": steps, "warnings": warnings}

    if operation == "transpose":
        tr = mat.T
        steps.append(make_step(2, "Transpose A^T", "Swap rows and columns.", format_expr(tr, prec, frac_mode), format_latex(tr), rule="Transpose"))
        return {"final_answer": format_expr(tr, prec, frac_mode), "final_latex": format_latex(tr), "steps": steps, "warnings": warnings}

    if operation == "rank":
        rk = mat.rank()
        tr_val = mat.trace() if rows == cols else None
        ans = f"Rank: {rk}" + (f" | Trace: {format_expr(tr_val, prec, frac_mode)}" if tr_val is not None else "")
        steps.append(make_step(2, "Rank & Trace", "Compute rank via row reduction.", ans, fr"\text{{rank}}(A) = {rk}", rule="Matrix Rank"))
        return {"final_answer": ans, "final_latex": fr"\text{{rank}}(A) = {rk}", "steps": steps, "warnings": warnings}

    if rows != cols:
        if operation in ("trace", "determinant", "inverse", "eigenvalues", "charpoly", "cofactor"):
            raise MathEngineError(
                f"Operation '{operation}' requires a square matrix, but got {rows}x{cols}.",
                code="MATRIX_NOT_SQUARE",
            )
        warnings.append("Determinant, inverse, and eigenvalues require a square matrix (rows == columns).")
        rk = mat.rank()
        ans = f"Non-square ({rows}x{cols}) | Rank: {rk}"
        return {"final_answer": ans, "final_latex": format_latex(mat), "steps": steps, "warnings": warnings}

    if operation == "trace":
        value = sp.simplify(mat.trace())
        ans = f"tr(A) = {format_expr(value, prec, frac_mode)}"
        steps.append(make_step(2, "Trace", "Add the diagonal entries of the square matrix.", ans, fr"\operatorname{{tr}}(A) = {format_latex(value)}", rule="Matrix Trace"))
        return {"final_answer": ans, "final_latex": fr"\operatorname{{tr}}(A) = {format_latex(value)}", "steps": steps, "warnings": warnings}

    if operation == "charpoly":
        lam = sp.Symbol("lambda")
        polynomial = sp.factor(mat.charpoly(lam).as_expr())
        ans = f"Characteristic polynomial: {format_expr(polynomial, prec, frac_mode)}"
        steps.append(make_step(2, "Characteristic Polynomial", "Compute det(λI − A).", ans, format_latex(polynomial), rule="Characteristic Polynomial"))
        return {"final_answer": ans, "final_latex": format_latex(polynomial), "steps": steps, "warnings": warnings}

    if operation == "cofactor":
        cof = mat.cofactor_matrix()
        ans = format_expr(cof, prec, frac_mode)
        steps.append(make_step(2, "Cofactor Matrix", "Compute each signed minor Cᵢⱼ = (−1)ⁱ⁺ʲ Mᵢⱼ.", ans, format_latex(cof), rule="Cofactors"))
        return {"final_answer": ans, "final_latex": format_latex(cof), "steps": steps, "warnings": warnings}

    det_val = sp.simplify(mat.det())
    steps.append(make_step(2, "Determinant det(A)", "Compute symbolic determinant.", format_expr(det_val, prec, frac_mode), fr"\det(A) = {format_latex(det_val)}", rule="Determinant"))

    if operation == "determinant":
        return {"final_answer": fr"det(A) = {format_expr(det_val, prec, frac_mode)}", "final_latex": fr"\det(A) = {format_latex(det_val)}", "steps": steps, "warnings": warnings}

    if operation == "inverse":
        if det_val == 0:
            warnings.append("Matrix is singular (det(A) = 0); inverse does not exist.")
            return {"final_answer": "Singular matrix (No inverse)", "final_latex": r"\text{No inverse}", "steps": steps, "warnings": warnings}
        inv = sp.simplify(mat.inv())
        steps.append(make_step(3, "Inverse Matrix A^(-1)", "Compute adj(A) / det(A).", format_expr(inv, prec, frac_mode), format_latex(inv), rule="Matrix Inverse"))
        return {"final_answer": format_expr(inv, prec, frac_mode), "final_latex": format_latex(inv), "steps": steps, "warnings": warnings}

    if operation == "eigenvalues":
        eigs = mat.eigenvals()
        eigenvectors = mat.eigenvects()
        eig_text = format_expr(list(eigs.keys()), prec, frac_mode)
        vector_text = "; ".join(
            f"λ={format_expr(value, prec, frac_mode)}: {format_expr(vectors, prec, frac_mode)}"
            for value, _multiplicity, vectors in eigenvectors
        )
        ans = f"Eigenvalues: {eig_text} | Eigenvectors: {vector_text}"
        steps.append(make_step(3, "Eigenvalues and Eigenvectors", "Solve det(A - λI) = 0, then find the nullspace of A - λI for each eigenvalue.",
                               ans, format_latex(eigenvectors), rule="Eigenpairs"))
        return {"final_answer": ans, "final_latex": format_latex(eigenvectors), "steps": steps, "warnings": warnings}

    if operation != "auto":
        raise MathEngineError(f"Unsupported matrix operation '{operation}'.", code="UNSUPPORTED_OPERATION")

    rk = mat.rank()
    inv_str = "Singular (no inverse)"
    if det_val != 0:
        inv_str = format_expr(sp.simplify(mat.inv()), prec, frac_mode)
    summary = f"det(A) = {format_expr(det_val, prec, frac_mode)} | Rank = {rk} | Inverse = {inv_str}"
    steps.append(make_step(3, "Summary", "Determinant, rank, and invertibility summary.", summary, fr"\det(A) = {format_latex(det_val)},\; \text{{rank}}(A) = {rk}", rule="Summary"))
    return {"final_answer": summary, "final_latex": fr"\det(A) = {format_latex(det_val)},\; \text{{rank}}(A) = {rk}", "steps": steps, "warnings": warnings}


def analyze_vector_pair_op(a: sp.Matrix, b: sp.Matrix, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    if a.rows != b.rows:
        raise MathEngineError(f"Vector dimensions must match ({a.rows}D vs {b.rows}D).", code="VECTOR_DIMENSION_ERROR")

    if operation == "dot":
        value = sp.simplify(a.dot(b))
        latex = format_latex(value)
        label = "Dot Product"
    elif operation == "cross":
        if a.rows != 3:
            raise MathEngineError("Cross product is defined here for 3D vectors only.", code="VECTOR_DIMENSION_ERROR")
        value = sp.simplify(a.cross(b))
        latex = format_latex(value)
        label = "Cross Product"
    elif operation == "angle":
        denom = sp.simplify(sp.sqrt(a.dot(a) * b.dot(b)))
        if denom == 0:
            raise MathEngineError("Angle is undefined when either vector is the zero vector.", code="ZERO_VECTOR_ANGLE")
        value = sp.simplify(sp.acos(sp.simplify(a.dot(b) / denom)))
        latex = format_latex(value)
        label = "Angle Between Vectors"
    elif operation == "projection":
        denom = sp.simplify(b.dot(b))
        if denom == 0:
            raise MathEngineError("Projection onto the zero vector is undefined.", code="ZERO_VECTOR_PROJECTION")
        value = sp.simplify((a.dot(b) / denom) * b)
        latex = format_latex(value)
        label = "Vector Projection"
    elif operation == "add":
        value = sp.simplify(a + b)
        latex = format_latex(value)
        label = "Vector Sum"
    elif operation == "subtract":
        value = sp.simplify(a - b)
        latex = format_latex(value)
        label = "Vector Difference"
    elif operation == "magnitude":
        return analyze_vector_op(a, "magnitude", settings)
    elif operation in ("unit_vector", "unit"):
        return analyze_vector_op(a, "unit_vector", settings)
    else:
        raise MathEngineError(f"Unsupported vector operation '{operation}'.", code="VECTOR_OPERATION_UNSUPPORTED")

    ans = format_expr(value, prec, frac_mode)
    steps = [
        make_step(1, "Input Vectors", "Verify matching dimensions for vectors a and b.", f"a = {format_expr(list(a), prec, frac_mode)}, b = {format_expr(list(b), prec, frac_mode)}", f"a={format_latex(a)},\\;b={format_latex(b)}", rule="Vector Input"),
        make_step(2, label, "Apply exact symbolic vector operation.", ans, latex, rule=label),
    ]
    return {"final_answer": ans, "final_latex": latex, "steps": steps, "warnings": []}


def analyze_vector_op(vec: sp.Matrix, operation: str, settings: Dict[str, Any]) -> Dict[str, Any]:
    prec = int(settings.get("decimalPrecision", 6))
    frac_mode = str(settings.get("fractionDisplay", "exact"))
    norm_val = sp.simplify(sp.sqrt(sum(c**2 for c in vec)))
    steps = [
        make_step(1, "Vector Components", "Inspect vector components.", format_expr(list(vec), prec, frac_mode), format_latex(vec), rule="Vector Input"),
        make_step(2, "Euclidean Magnitude ||v||", "Compute √(v_1² + v_2² + ...).", format_expr(norm_val, prec, frac_mode), format_latex(norm_val), rule="Vector Norm"),
    ]
    if operation == "magnitude":
        return {"final_answer": fr"||v|| = {format_expr(norm_val, prec, frac_mode)}", "final_latex": fr"\|v\| = {format_latex(norm_val)}", "steps": steps, "warnings": []}

    if operation in ("dot", "cross", "angle", "projection", "add", "subtract"):
        raise MathEngineError(
            f"Operation '{operation}' requires two vectors (e.g., dot(vec(1,2), vec(3,4))).",
            code="TWO_VECTORS_REQUIRED",
        )

    if norm_val == 0:
        return {
            "final_answer": "Zero vector (no unit vector)",
            "final_latex": r"\vec{0}",
            "steps": steps,
            "warnings": ["Zero vector has magnitude 0; unit vector v / ||v|| is undefined."],
        }

    unit_v = [sp.simplify(c / norm_val) for c in vec]
    ans = f"Magnitude: {format_expr(norm_val, prec, frac_mode)} | Unit Vector: <{format_expr(unit_v, prec, frac_mode)}>"
    steps.append(make_step(3, "Unit Vector v / ||v||", "Divide each component by magnitude.", ans, format_latex(unit_v), rule="Unit Vector"))
    return {"final_answer": ans, "final_latex": format_latex(unit_v), "steps": steps, "warnings": []}


def build_graph_payload(
    expr_or_lhs: sp.Expr,
    rhs: Optional[sp.Expr] = None,
    rel_op: Optional[str] = None,
    var: Optional[sp.Symbol] = None,
    x_min: float = -10.0,
    x_max: float = 10.0,
    num_points: int = 500,
    title: str = "Function Graph",
) -> Dict[str, Any]:
    v = var or sp.Symbol("x", real=True)
    traces: List[Dict[str, Any]] = []
    key_points: List[Dict[str, Any]] = []

    xs = np.linspace(x_min, x_max, num_points)
    if rhs is None:
        target_expr = expr_or_lhs
    elif rel_op == "=":
        y_sym = sp.Symbol("y", real=True)
        if expr_or_lhs == y_sym:
            target_expr = rhs
        elif rhs == y_sym:
            target_expr = expr_or_lhs
        elif (expr_or_lhs.has(y_sym) or rhs.has(y_sym)) and v != y_sym:
            try:
                y_branches = sp.solve(sp.Eq(expr_or_lhs, rhs), y_sym)
                target_expr = y_branches[0] if len(y_branches) == 1 else expr_or_lhs - rhs
            except Exception:
                target_expr = expr_or_lhs - rhs
        else:
            target_expr = expr_or_lhs - rhs
    else:
        target_expr = expr_or_lhs - rhs

    try:
        fn_numeric = sp.lambdify(v, target_expr, modules=["numpy"])
        ys_raw = fn_numeric(xs)
        ys_arr = np.array(ys_raw, dtype=float)
        if ys_arr.ndim == 0:
            ys_arr = np.full_like(xs, float(ys_arr))
    except Exception:
        ys_arr = np.full_like(xs, np.nan)

    clean_x: List[Optional[float]] = []
    clean_y: List[Optional[float]] = []
    prev_y: Optional[float] = None
    y_span = max(10.0, abs(x_max - x_min))

    for x_val, y_val in zip(xs, ys_arr):
        if not np.isfinite(y_val) or abs(y_val) > 1e5:
            if clean_x and clean_x[-1] is not None:
                clean_x.append(None)
                clean_y.append(None)
            prev_y = None
            continue
        if prev_y is not None and abs(float(y_val) - prev_y) > y_span * 15:
            clean_x.append(None)
            clean_y.append(None)
        clean_x.append(round(float(x_val), 5))
        clean_y.append(round(float(y_val), 5))
        prev_y = float(y_val)

    main_trace: Dict[str, Any] = {
        "name": format_expr(target_expr),
        "x": clean_x,
        "y": clean_y,
        "type": "scatter",
        "mode": "lines",
        "line": {"color": "#1685F8", "width": 2.5},
    }
    if rel_op in ("<", "<=", ">", ">="):
        main_trace["fill"] = "tozeroy" if rel_op in ("<", "<=") else "tonexty"
        main_trace["fillcolor"] = "rgba(22, 133, 248, 0.16)"
    traces.append(main_trace)

    if target_expr.free_symbols <= {v}:
        try:
            y0 = target_expr.subs(v, 0)
            if y0.is_real and y0.is_finite:
                y0_f = float(y0.evalf())
                if abs(y0_f) < 1e4:
                    key_points.append({"label": f"Y-Int (0, {round(y0_f, 4)})", "x": 0.0, "y": round(y0_f, 4), "color": "#22C55E"})
        except Exception:
            pass

        try:
            sols = sp.solve(sp.Eq(target_expr, 0), v)
            for s in sols:
                if s.is_real and s.is_finite:
                    rx = float(s.evalf())
                    if x_min <= rx <= x_max:
                        key_points.append({"label": f"Root ({round(rx, 4)}, 0)", "x": round(rx, 4), "y": 0.0, "color": "#F59E0B"})
        except Exception:
            pass

        try:
            if target_expr.is_polynomial(v):
                poly = sp.Poly(target_expr, v)
                if poly.degree() == 2:
                    coeffs = poly.all_coeffs()
                    if coeffs[0] != 0:
                        vx = -coeffs[1] / (2 * coeffs[0])
                        vy = target_expr.subs(v, vx)
                        if vx.is_real and vy.is_real:
                            key_points.append({
                                "label": f"Vertex ({round(float(vx.evalf()), 4)}, {round(float(vy.evalf()), 4)})",
                                "x": round(float(vx.evalf()), 4),
                                "y": round(float(vy.evalf()), 4),
                                "color": "#EF4444",
                            })
        except Exception:
            pass

    if key_points:
        traces.append(
            {
                "name": "Key Points",
                "x": [p["x"] for p in key_points],
                "y": [p["y"] for p in key_points],
                "text": [p["label"] for p in key_points],
                "type": "scatter",
                "mode": "markers",
                "marker": {
                    "size": 8,
                    "color": [p["color"] for p in key_points],
                    "line": {"color": "#E8E9EC", "width": 1.2},
                },
            }
        )

    axis_label = "θ" if v.name == "theta" else v.name
    graph_kind = "inequality2d" if rel_op in ("<", "<=", ">", ">=") else "function2d"
    return {
        "kind": graph_kind,
        "title": title,
        "xRange": [x_min, x_max],
        "traces": traces,
        "keyPoints": key_points,
        "layout": {
            "paper_bgcolor": "#202226",
            "plot_bgcolor": "#1B1C20",
            "font": {"color": "#E8E9EC", "family": "JetBrains Mono, monospace", "size": 11},
            "xaxis": {"title": axis_label, "gridcolor": "#303238", "zerolinecolor": "#3F424A", "range": [x_min, x_max]},
            "yaxis": {"title": "y", "gridcolor": "#303238", "zerolinecolor": "#3F424A"},
        },
    }


# ==============================================================================
# 5B. SMART UNIT SYSTEM & DIMENSIONAL ANALYSIS ENGINE
# ==============================================================================

import math as _py_math
from fractions import Fraction as _PyFraction

def _zero_dim_py() -> Dict[str, float]:
    return {"L": 0.0, "M": 0.0, "T": 0.0, "Theta": 0.0, "A": 0.0}

def _make_dim_py(**kwargs: float) -> Dict[str, float]:
    d = _zero_dim_py()
    for k, v in kwargs.items():
        d[k] = float(v)
    return d

def _dims_equal_py(a: Dict[str, float], b: Dict[str, float]) -> bool:
    return all(abs(a[k] - b[k]) < 1e-9 for k in ("L", "M", "T", "Theta", "A"))

def _is_dimensionless_py(d: Dict[str, float]) -> bool:
    return _dims_equal_py(d, _zero_dim_py())

def _mul_dims_py(a: Dict[str, float], b: Dict[str, float]) -> Dict[str, float]:
    return {k: a[k] + b[k] for k in ("L", "M", "T", "Theta", "A")}

def _div_dims_py(a: Dict[str, float], b: Dict[str, float]) -> Dict[str, float]:
    return {k: a[k] - b[k] for k in ("L", "M", "T", "Theta", "A")}

def _pow_dim_py(d: Dict[str, float], exp: float) -> Dict[str, float]:
    return {k: d[k] * exp for k in ("L", "M", "T", "Theta", "A")}

def _to_sup_num_py(n: float) -> str:
    s_num = str(int(n)) if abs(n - round(n)) < 1e-9 else str(round(n, 3))
    sup_map = {"0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻"}
    return "".join(sup_map.get(c, c) for c in s_num)

UNIT_CATEGORIES_PY: List[Dict[str, Any]] = [
    {"name": "Length", "units": [
        {"unitId": "m", "label": "m", "factor": 1.0, "dim": _make_dim_py(L=1)},
        {"unitId": "km", "label": "km", "factor": 1000.0, "dim": _make_dim_py(L=1)},
        {"unitId": "cm", "label": "cm", "factor": 0.01, "dim": _make_dim_py(L=1)},
        {"unitId": "mm", "label": "mm", "factor": 0.001, "dim": _make_dim_py(L=1)},
        {"unitId": "μm", "label": "μm", "factor": 1e-6, "dim": _make_dim_py(L=1), "aliases": ["um"]},
        {"unitId": "in", "label": "in", "factor": 0.0254, "dim": _make_dim_py(L=1)},
        {"unitId": "ft", "label": "ft", "factor": 0.3048, "dim": _make_dim_py(L=1)},
    ]},
    {"name": "Mass", "units": [
        {"unitId": "kg", "label": "kg", "factor": 1.0, "dim": _make_dim_py(M=1)},
        {"unitId": "g", "label": "g", "factor": 0.001, "dim": _make_dim_py(M=1)},
        {"unitId": "mg", "label": "mg", "factor": 1e-6, "dim": _make_dim_py(M=1)},
        {"unitId": "ton", "label": "ton", "factor": 1000.0, "dim": _make_dim_py(M=1), "aliases": ["t"]},
        {"unitId": "lb", "label": "lb", "factor": 0.45359237, "dim": _make_dim_py(M=1), "aliases": ["lbm"]},
    ]},
    {"name": "Time", "units": [
        {"unitId": "s", "label": "s", "factor": 1.0, "dim": _make_dim_py(T=1), "aliases": ["sec"]},
        {"unitId": "ms", "label": "ms", "factor": 0.001, "dim": _make_dim_py(T=1)},
        {"unitId": "min", "label": "min", "factor": 60.0, "dim": _make_dim_py(T=1)},
        {"unitId": "h", "label": "h", "factor": 3600.0, "dim": _make_dim_py(T=1), "aliases": ["hr"]},
        {"unitId": "day", "label": "day", "factor": 86400.0, "dim": _make_dim_py(T=1)},
    ]},
    {"name": "Velocity", "units": [
        {"unitId": "m/s", "label": "m/s", "factor": 1.0, "dim": _make_dim_py(L=1, T=-1)},
        {"unitId": "km/h", "label": "km/h", "factor": 1.0 / 3.6, "dim": _make_dim_py(L=1, T=-1), "aliases": ["kph"]},
        {"unitId": "mph", "label": "mph", "factor": 0.44704, "dim": _make_dim_py(L=1, T=-1), "aliases": ["mi/h"]},
    ]},
    {"name": "Acceleration", "units": [
        {"unitId": "m/s^2", "label": "m/s²", "factor": 1.0, "dim": _make_dim_py(L=1, T=-2), "aliases": ["m/s²"]},
        {"unitId": "g0", "label": "g", "factor": 9.80665, "dim": _make_dim_py(L=1, T=-2), "aliases": ["g0", "g_0", "g₀"]},
    ]},
    {"name": "Force", "units": [
        {"unitId": "N", "label": "N", "factor": 1.0, "dim": _make_dim_py(M=1, L=1, T=-2)},
        {"unitId": "kN", "label": "kN", "factor": 1000.0, "dim": _make_dim_py(M=1, L=1, T=-2)},
        {"unitId": "lbf", "label": "lbf", "factor": 4.4482216152605, "dim": _make_dim_py(M=1, L=1, T=-2)},
    ]},
    {"name": "Energy", "units": [
        {"unitId": "J", "label": "J", "factor": 1.0, "dim": _make_dim_py(M=1, L=2, T=-2)},
        {"unitId": "kJ", "label": "kJ", "factor": 1000.0, "dim": _make_dim_py(M=1, L=2, T=-2)},
        {"unitId": "cal", "label": "cal", "factor": 4.184, "dim": _make_dim_py(M=1, L=2, T=-2)},
        {"unitId": "kWh", "label": "kWh", "factor": 3600000.0, "dim": _make_dim_py(M=1, L=2, T=-2)},
    ]},
    {"name": "Power", "units": [
        {"unitId": "W", "label": "W", "factor": 1.0, "dim": _make_dim_py(M=1, L=2, T=-3)},
        {"unitId": "kW", "label": "kW", "factor": 1000.0, "dim": _make_dim_py(M=1, L=2, T=-3)},
        {"unitId": "MW", "label": "MW", "factor": 1000000.0, "dim": _make_dim_py(M=1, L=2, T=-3)},
        {"unitId": "hp", "label": "hp", "factor": 745.6998715822702, "dim": _make_dim_py(M=1, L=2, T=-3)},
    ]},
    {"name": "Pressure", "units": [
        {"unitId": "Pa", "label": "Pa", "factor": 1.0, "dim": _make_dim_py(M=1, L=-1, T=-2)},
        {"unitId": "kPa", "label": "kPa", "factor": 1000.0, "dim": _make_dim_py(M=1, L=-1, T=-2)},
        {"unitId": "MPa", "label": "MPa", "factor": 1000000.0, "dim": _make_dim_py(M=1, L=-1, T=-2)},
        {"unitId": "bar", "label": "bar", "factor": 100000.0, "dim": _make_dim_py(M=1, L=-1, T=-2)},
        {"unitId": "psi", "label": "psi", "factor": 6894.757293168361, "dim": _make_dim_py(M=1, L=-1, T=-2)},
    ]},
    {"name": "Temperature", "units": [
        {"unitId": "K", "label": "K", "factor": 1.0, "offset": 0.0, "isAffineTemp": True, "dim": _make_dim_py(Theta=1)},
        {"unitId": "°C", "label": "°C", "factor": 1.0, "offset": 273.15, "isAffineTemp": True, "dim": _make_dim_py(Theta=1), "aliases": ["degC", "C"]},
        {"unitId": "°F", "label": "°F", "factor": 5.0 / 9.0, "offset": 459.67 * 5.0 / 9.0, "isAffineTemp": True, "dim": _make_dim_py(Theta=1), "aliases": ["degF", "F"]},
    ]},
    {"name": "Volume", "units": [
        {"unitId": "m^3", "label": "m³", "factor": 1.0, "dim": _make_dim_py(L=3), "aliases": ["m³"]},
        {"unitId": "L", "label": "L", "factor": 0.001, "dim": _make_dim_py(L=3), "aliases": ["l"]},
        {"unitId": "mL", "label": "mL", "factor": 1e-6, "dim": _make_dim_py(L=3), "aliases": ["ml"]},
    ]},
    {"name": "Angle", "units": [
        {"unitId": "rad", "label": "rad", "factor": 1.0, "dim": _make_dim_py(A=1)},
        {"unitId": "deg", "label": "deg", "factor": _py_math.pi / 180.0, "dim": _make_dim_py(A=1), "aliases": ["°"]},
    ]},
    {"name": "Area", "units": [
        {"unitId": "m^2", "label": "m²", "factor": 1.0, "dim": _make_dim_py(L=2), "aliases": ["m²"]},
        {"unitId": "cm^2", "label": "cm²", "factor": 1e-4, "dim": _make_dim_py(L=2), "aliases": ["cm²"]},
        {"unitId": "km^2", "label": "km²", "factor": 1e6, "dim": _make_dim_py(L=2), "aliases": ["km²"]},
    ]},
    {"name": "Density", "units": [
        {"unitId": "kg/m^3", "label": "kg/m³", "factor": 1.0, "dim": _make_dim_py(M=1, L=-3), "aliases": ["kg/m³"]},
        {"unitId": "g/cm^3", "label": "g/cm³", "factor": 1000.0, "dim": _make_dim_py(M=1, L=-3), "aliases": ["g/cm³"]},
    ]},
]

UNIT_LOOKUP_PY: Dict[str, Dict[str, Any]] = {}
for _grp in UNIT_CATEGORIES_PY:
    for _u in _grp["units"]:
        UNIT_LOOKUP_PY[_u["unitId"]] = _u
        UNIT_LOOKUP_PY[_u["label"]] = _u
        for _al in _u.get("aliases", []):
            UNIT_LOOKUP_PY.setdefault(_al, _u)

_MULTI_WORD_UNITS_PY = sorted(
    [k for k in UNIT_LOOKUP_PY.keys() if len(k) >= 2 or k in ("°C", "°F")],
    key=len,
    reverse=True,
)
_SINGLE_CHAR_UNITS_PY = {"m", "g", "s", "h", "N", "J", "W", "K", "L"}
_UNIT_MATH_FUNCS_PY = {
    "sqrt", "cbrt", "root", "abs", "sin", "cos", "tan", "cot", "sec", "csc",
    "asin", "acos", "atan", "arcsin", "arccos", "arctan", "ln", "log", "exp",
    "floor", "ceil", "round",
}


def _format_dim_sig_py(d: Dict[str, float]) -> str:
    if _is_dimensionless_py(d):
        return "Dimensionless [1]"
    parts: List[str] = []
    for sym, key in (("M", "M"), ("L", "L"), ("T", "T"), ("Θ", "Theta"), ("A", "A")):
        p = d[key]
        if abs(p) < 1e-9:
            continue
        rounded = round(p, 3)
        parts.append(sym if abs(rounded - 1.0) < 1e-9 else f"{sym}{_to_sup_num_py(rounded)}")
    return "[" + "·".join(parts) + "]"


def _describe_dim_name_py(d: Dict[str, float]) -> str:
    if _is_dimensionless_py(d): return "Dimensionless"
    if _dims_equal_py(d, _make_dim_py(L=1)): return "Length"
    if _dims_equal_py(d, _make_dim_py(L=2)): return "Area"
    if _dims_equal_py(d, _make_dim_py(L=3)): return "Volume"
    if _dims_equal_py(d, _make_dim_py(M=1)): return "Mass"
    if _dims_equal_py(d, _make_dim_py(T=1)): return "Time"
    if _dims_equal_py(d, _make_dim_py(Theta=1)): return "Temperature"
    if _dims_equal_py(d, _make_dim_py(A=1)): return "Angle"
    if _dims_equal_py(d, _make_dim_py(L=1, T=-1)): return "Velocity"
    if _dims_equal_py(d, _make_dim_py(L=1, T=-2)): return "Acceleration"
    if _dims_equal_py(d, _make_dim_py(M=1, L=1, T=-2)): return "Force"
    if _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-2)): return "Energy / Work"
    if _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-3)): return "Power"
    if _dims_equal_py(d, _make_dim_py(M=1, L=-1, T=-2)): return "Pressure / Stress"
    if _dims_equal_py(d, _make_dim_py(M=1, L=-3)): return "Density"
    if _dims_equal_py(d, _make_dim_py(M=1, L=1, T=-1)): return "Momentum"
    return f"Compound Quantity {_format_dim_sig_py(d)}"


def _format_compound_si_unit_py(d: Dict[str, float]) -> str:
    if _is_dimensionless_py(d): return ""
    if _dims_equal_py(d, _make_dim_py(L=1)): return "m"
    if _dims_equal_py(d, _make_dim_py(L=2)): return "m²"
    if _dims_equal_py(d, _make_dim_py(L=3)): return "m³"
    if _dims_equal_py(d, _make_dim_py(M=1)): return "kg"
    if _dims_equal_py(d, _make_dim_py(T=1)): return "s"
    if _dims_equal_py(d, _make_dim_py(Theta=1)): return "K"
    if _dims_equal_py(d, _make_dim_py(A=1)): return "rad"
    if _dims_equal_py(d, _make_dim_py(L=1, T=-1)): return "m/s"
    if _dims_equal_py(d, _make_dim_py(L=1, T=-2)): return "m/s²"
    if _dims_equal_py(d, _make_dim_py(M=1, L=1, T=-2)): return "N"
    if _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-2)): return "J"
    if _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-3)): return "W"
    if _dims_equal_py(d, _make_dim_py(M=1, L=-1, T=-2)): return "Pa"
    if _dims_equal_py(d, _make_dim_py(M=1, L=-3)): return "kg/m³"

    pos: List[str] = []
    neg: List[str] = []
    for u, key in (("kg", "M"), ("m", "L"), ("s", "T"), ("K", "Theta"), ("rad", "A")):
        p = d[key]
        if abs(p) < 1e-9:
            continue
        absp = round(abs(p), 3)
        fmt = u if abs(absp - 1.0) < 1e-9 else f"{u}{_to_sup_num_py(absp)}"
        if p > 0:
            pos.append(fmt)
        else:
            neg.append(fmt)
    num_str = "·".join(pos) if pos else "1"
    if not neg:
        return num_str
    if len(neg) == 1:
        return f"{num_str}/{neg[0]}"
    return f"{num_str}/({'·'.join(neg)})"


def _format_unit_pretty_py(raw: str) -> str:
    clean = raw.strip().strip("[]")
    if clean == "g0":
        return "g₀"
    udef = UNIT_LOOKUP_PY.get(clean)
    if udef and "*" not in clean and "·" not in clean:
        return udef["label"]
    out = clean.replace("*", "·")
    out = re.sub(r"\^\((-?\d+)\)", lambda m: _to_sup_num_py(int(m.group(1))), out)
    out = re.sub(r"\^(-?\d+)", lambda m: _to_sup_num_py(int(m.group(1))), out)
    return out


def _get_compatible_units_py(d: Dict[str, float]) -> List[Dict[str, str]]:
    out: List[Dict[str, str]] = []
    seen: set[str] = set()
    for cat in UNIT_CATEGORIES_PY:
        for u in cat["units"]:
            if _dims_equal_py(u["dim"], d) and u["unitId"] not in seen:
                seen.add(u["unitId"])
                out.append({"unitId": u["unitId"], "label": u["label"]})
    if _dims_equal_py(d, _make_dim_py(M=1, L=1, T=-2)):
        out.append({"unitId": "kg*m/s^2", "label": "kg·m/s²"})
    elif _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-2)):
        out.extend([{"unitId": "N*m", "label": "N·m"}, {"unitId": "kg*m^2/s^2", "label": "kg·m²/s²"}])
    elif _dims_equal_py(d, _make_dim_py(M=1, L=2, T=-3)):
        out.append({"unitId": "J/s", "label": "J/s"})
    elif _dims_equal_py(d, _make_dim_py(M=1, L=-1, T=-2)):
        out.append({"unitId": "N/m^2", "label": "N/m²"})
    if not out and not _is_dimensionless_py(d):
        auto = _format_compound_si_unit_py(d)
        if auto:
            out.append({"unitId": auto, "label": auto})
    return out


def _normalize_unit_text_py(raw: str) -> str:
    s = raw.strip().strip("[]").replace("·", "*").replace("×", "*").replace("÷", "/").replace("−", "-")
    for sup_c, d_c in (("⁰", "^0"), ("¹", "^1"), ("²", "^2"), ("³", "^3"), ("⁴", "^4"), ("⁵", "^5"), ("⁶", "^6"), ("⁷", "^7"), ("⁸", "^8"), ("⁹", "^9")):
        s = s.replace(sup_c, d_c)
    return s


def parse_unit_spec_py(raw_spec: str) -> Dict[str, Any]:
    trimmed = raw_spec.strip()
    direct = UNIT_LOOKUP_PY.get(trimmed) or UNIT_LOOKUP_PY.get(trimmed.strip("[]"))
    if direct:
        return {
            "factor": direct["factor"],
            "dim": dict(direct["dim"]),
            "displayLabel": direct["label"],
            "affineDef": direct if direct.get("isAffineTemp") else None,
        }
    s = _normalize_unit_text_py(trimmed)
    if not s:
        raise MathEngineError("Empty unit specification.", code="INVALID_UNIT")
    pos = 0

    def skip_ws() -> None:
        nonlocal pos
        while pos < len(s) and s[pos].isspace():
            pos += 1

    def parse_exponent() -> float:
        nonlocal pos
        pos += 1  # '^'
        skip_ws()
        wrapped = False
        if pos < len(s) and s[pos] == "(":
            wrapped = True
            pos += 1
            skip_ws()
        m_num = re.match(r"^(-?\d+(?:\.\d+)?)", s[pos:])
        if not m_num:
            raise MathEngineError(f"Expected numeric exponent in unit '{raw_spec}'.", code="INVALID_UNIT")
        val = float(m_num.group(1))
        pos += len(m_num.group(1))
        if wrapped:
            skip_ws()
            if pos >= len(s) or s[pos] != ")":
                raise MathEngineError(f"Unclosed exponent parenthesis in unit '{raw_spec}'.", code="INVALID_UNIT")
            pos += 1
        return val

    def parse_factor() -> Dict[str, Any]:
        nonlocal pos
        skip_ws()
        if pos < len(s) and s[pos] == "(":
            pos += 1
            inner = parse_expr_u()
            skip_ws()
            if pos >= len(s) or s[pos] != ")":
                raise MathEngineError(f"Unclosed parenthesis in unit '{raw_spec}'.", code="INVALID_UNIT")
            pos += 1
            skip_ws()
            if pos < len(s) and s[pos] == "^":
                exp = parse_exponent()
                return {"factor": inner["factor"] ** exp, "dim": _pow_dim_py(inner["dim"], exp), "isPureSingle": None}
            return inner
        m_tok = re.match(r"^([°]?[A-Za-zμ_][A-Za-z0-9_°]*|°[CF])", s[pos:])
        if not m_tok:
            raise MathEngineError(f"Invalid unit token near '{s[pos:]}' in '{raw_spec}'.", code="INVALID_UNIT")
        sym = m_tok.group(1)
        pos += len(sym)
        udef = UNIT_LOOKUP_PY.get(sym)
        if not udef:
            raise MathEngineError(f"Unknown unit '{sym}'.", code="UNKNOWN_UNIT")
        skip_ws()
        if pos < len(s) and s[pos] == "^":
            exp = parse_exponent()
            return {
                "factor": udef["factor"] ** exp,
                "dim": _pow_dim_py(udef["dim"], exp),
                "isPureSingle": udef if (abs(exp - 1.0) < 1e-9 and udef.get("isAffineTemp")) else None,
            }
        return {"factor": udef["factor"], "dim": dict(udef["dim"]), "isPureSingle": udef if udef.get("isAffineTemp") else None}

    def parse_expr_u() -> Dict[str, Any]:
        nonlocal pos
        left = parse_factor()
        while True:
            skip_ws()
            if pos >= len(s):
                break
            op = s[pos]
            if op in ("*", "/"):
                pos += 1
                right = parse_factor()
                left = {
                    "factor": left["factor"] * right["factor"] if op == "*" else left["factor"] / right["factor"],
                    "dim": _mul_dims_py(left["dim"], right["dim"]) if op == "*" else _div_dims_py(left["dim"], right["dim"]),
                    "isPureSingle": None,
                }
            else:
                break
        return left

    res = parse_expr_u()
    skip_ws()
    if pos < len(s):
        raise MathEngineError(f"Unexpected token '{s[pos:]}' in unit '{raw_spec}'.", code="INVALID_UNIT")
    return {
        "factor": res["factor"],
        "dim": res["dim"],
        "displayLabel": _format_unit_pretty_py(trimmed),
        "affineDef": res["isPureSingle"],
    }


def _preprocess_physical_input_py(raw: str) -> str:
    s = raw.strip()
    sup_digits = {"⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-"}
    def _sup_repl(m: re.Match[str]) -> str:
        digits = "".join(sup_digits.get(c, c) for c in m.group(1))
        return f"^({digits})" if (len(digits) > 1 or digits.startswith("-")) else f"^{digits}"
    s = re.sub(r"([⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+)", _sup_repl, s)
    s = re.sub(r"√\s*\(", "sqrt(", s)
    s = re.sub(r"√\s*([0-9A-Za-z]+)", r"sqrt(\1)", s)
    s = re.sub(r"∛\s*\(", "cbrt(", s)
    s = s.replace("π", "pi").replace("×", "*").replace("·", "*").replace("÷", "/").replace("−", "-").replace("–", "-")
    s = re.sub(r"g₀|g_0", "g0", s)
    s = re.sub(r"\barcsin\b", "asin", s)
    s = re.sub(r"\barccos\b", "acos", s)
    s = re.sub(r"\barctan\b", "atan", s)
    return s


def _tokenize_physical_expression_py(raw_input: str) -> Tuple[List[Dict[str, Any]], bool, bool, bool]:
    s = _preprocess_physical_input_py(raw_input)
    tokens: List[Dict[str, Any]] = []
    has_units = False
    has_explicit_brackets = False
    has_unknown_id = False
    i = 0

    def is_unit_context_single() -> bool:
        if not tokens:
            return False
        prev = tokens[-1]
        if prev["type"] == "num":
            return True
        if prev["type"] == "op" and prev["val"] in ("/", "*"):
            if len(tokens) >= 2 and tokens[-2]["type"] == "unit":
                return True
        return False

    while i < len(s):
        if s[i].isspace():
            i += 1
            continue
        if s[i] == "[":
            close_idx = s.find("]", i + 1)
            if close_idx > i + 1:
                inner = s[i + 1 : close_idx].strip()
                try:
                    spec = parse_unit_spec_py(inner)
                    tokens.append({"type": "unit", "spec": spec, "raw": inner})
                    has_units = True
                    has_explicit_brackets = True
                    i = close_idx + 1
                    continue
                except MathEngineError:
                    if "," not in inner and ";" not in inner:
                        raise
        if s[i].isdigit() or s[i] == ".":
            m_num = re.match(r"^(\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?", s[i:])
            if m_num:
                num_str = m_num.group(0)
                tokens.append({"type": "num", "val": float(num_str), "raw": num_str})
                i += len(num_str)
                continue
        matched_u = False
        for u_key in _MULTI_WORD_UNITS_PY:
            if s.startswith(u_key, i):
                next_ch = s[i + len(u_key)] if (i + len(u_key)) < len(s) else ""
                boundary_ok = (not re.match(r"[A-Za-z0-9_]", next_ch)) if next_ch else True
                if u_key in ("°C", "°F"):
                    boundary_ok = True
                is_fn_call = next_ch == "("
                prev = tokens[-1] if tokens else None
                needs_prefix = u_key in ("in", "day", "min", "ton", "bar", "cal", "psi", "hp", "lb", "ft", "g0")
                in_ctx = (prev is not None and prev["type"] == "num") or (
                    prev is not None and prev["type"] == "op" and prev["val"] in ("/", "*") and len(tokens) >= 2 and tokens[-2]["type"] == "unit"
                )
                if boundary_ok and not is_fn_call and (not needs_prefix or in_ctx):
                    spec = parse_unit_spec_py(u_key)
                    tokens.append({"type": "unit", "spec": spec, "raw": u_key})
                    has_units = True
                    i += len(u_key)
                    matched_u = True
                    break
        if matched_u:
            continue
        if s[i] in "+-*/^(),":
            tokens.append({"type": "op", "val": s[i]})
            i += 1
            continue
        m_id = re.match(r"^([A-Za-z_°μ][A-Za-z0-9_]*)", s[i:])
        if m_id:
            word = m_id.group(1)
            rest_after = s[i + len(word):]
            if word in _UNIT_MATH_FUNCS_PY and (rest_after.startswith("(") or re.match(r"^\s*\(", rest_after)):
                tokens.append({"type": "fn", "name": word})
                i += len(word)
                continue
            if word == "pi":
                tokens.append({"type": "const", "val": _py_math.pi, "raw": "π"})
                i += len(word)
                continue
            if word == "e" and not is_unit_context_single():
                tokens.append({"type": "const", "val": _py_math.e, "raw": "e"})
                i += len(word)
                continue
            if word in _SINGLE_CHAR_UNITS_PY and is_unit_context_single():
                spec = parse_unit_spec_py(word)
                tokens.append({"type": "unit", "spec": spec, "raw": word})
                has_units = True
                i += len(word)
                continue
            tokens.append({"type": "unknown_id", "val": word})
            has_unknown_id = True
            i += len(word)
            continue
        tokens.append({"type": "unknown_id", "val": s[i]})
        has_unknown_id = True
        i += 1
    return tokens, has_units, has_explicit_brackets, has_unknown_id


def detect_unit_expression_py(raw_input: str) -> bool:
    if not raw_input or not isinstance(raw_input, str):
        return False
    trimmed = raw_input.strip()
    if re.search(r"[;=<>≤≥≠]", trimmed):
        return False
    if re.match(r"^(Matrix|vec|parametric|polar|piecewise|Limit|Sum|Product|Integral|Derivative|linreg|taylor)\s*\(", trimmed, re.IGNORECASE):
        return False
    try:
        _toks, has_units, has_explicit, has_unknown = _tokenize_physical_expression_py(trimmed)
        if not has_units:
            return False
        if has_unknown and not has_explicit:
            return False
        return True
    except Exception:
        return bool(re.search(r"\[[A-Za-zμ°0-9/*^·]+\]", trimmed))


def _format_clean_num_py(n: float, precision: int = 6) -> str:
    if not _py_math.isfinite(n):
        return str(n)
    if abs(n) < 1e-12:
        return "0"
    rounded = round(n, precision)
    if rounded == 0.0:
        return "0"
    if abs(rounded - round(rounded)) < 1e-11:
        return str(int(round(rounded)))
    return f"{rounded:.{precision}f}".rstrip("0").rstrip(".")


def _to_fraction_approx_py(val: float) -> Optional[str]:
    if not _py_math.isfinite(val) or abs(val - round(val)) < 1e-9:
        return None
    try:
        frac = _PyFraction(val).limit_denominator(1000)
        if frac.denominator > 1 and abs(val - float(frac)) < 1e-6:
            return f"{frac.numerator}/{frac.denominator}"
    except Exception:
        pass
    return None


def _format_unit_latex_py(unit_display: str) -> str:
    if not unit_display:
        return ""
    s = unit_display.strip()
    if s == "K (ΔT)": return r"\text{K}\;(\Delta T)"
    if s == "°C (ΔT)": return r"{}^{\circ}\text{C}\;(\Delta T)"
    if s == "°F (ΔT)": return r"{}^{\circ}\text{F}\;(\Delta T)"
    if s == "°C": return r"{}^{\circ}\text{C}"
    if s == "°F": return r"{}^{\circ}\text{F}"
    if s in ("g₀", "g0"): return r"\text{g}_{0}"
    sup_rev = {"⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-"}
    s = re.sub(r"°([CF])", r"{}^{\\circ}\\text{\1}", s)
    s = re.sub(r"([A-Za-zμ]+)([⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+)", lambda m: f"\\text{{{m.group(1)}}}^{{{''.join(sup_rev.get(c, c) for c in m.group(2))}}}", s)
    def _wrap_sym(m: re.Match[str]) -> str:
        start = m.start()
        before = s[max(0, start - 6):start]
        if before.endswith("\\text{") or before.endswith("\\"):
            return m.group(0)
        return f"\\text{{{m.group(0)}}}"
    s = re.sub(r"([A-Za-zμ]+)", _wrap_sym, s)
    return s.replace("·", r"\cdot ")


def solve_unit_expression_py(
    raw_input: str,
    cfg: Dict[str, Any],
    unit_mode: str = "auto",
    target_unit: str = "",
) -> Dict[str, Any]:
    prec = int(cfg.get("decimalPrecision", 6))
    u_mode = "custom" if (unit_mode == "custom" and target_unit.strip()) else "auto"
    req_target = target_unit.strip()

    tokens, _has_u, _has_eb, has_unknown = _tokenize_physical_expression_py(raw_input)
    if has_unknown:
        unk = next((t for t in tokens if t["type"] == "unknown_id"), None)
        raise MathEngineError(
            f"Unsupported symbolic variable '{unk['val'] if unk else ''}' inside a dimensional physical calculation.",
            code="DIMENSIONAL_VARIABLE_ERROR",
        )

    parsed_inputs: List[Dict[str, str]] = []
    idx = 0

    def peek(offset: int = 0) -> Optional[Dict[str, Any]]:
        pos_i = idx + offset
        return tokens[pos_i] if pos_i < len(tokens) else None

    def consume() -> Dict[str, Any]:
        nonlocal idx
        tok = tokens[idx]
        idx += 1
        return tok

    def add_phys(a: Dict[str, Any], b: Dict[str, Any], op: str) -> Dict[str, Any]:
        if not _dims_equal_py(a["dim"], b["dim"]):
            raise MathEngineError(
                f"Dimensional mismatch: cannot {'add' if op == '+' else 'subtract'} {_describe_dim_name_py(a['dim'])} {_format_dim_sig_py(a['dim'])} and {_describe_dim_name_py(b['dim'])} {_format_dim_sig_py(b['dim'])}. Only quantities with identical physical dimensions can be combined with {op}.",
                code="DIMENSIONAL_MISMATCH",
            )
        if _dims_equal_py(a["dim"], _make_dim_py(Theta=1)):
            a_kind = a.get("tempKind") or "absolute"
            b_kind = b.get("tempKind") or "absolute"
            if op == "+":
                if a_kind == "absolute" and b_kind == "absolute":
                    raise MathEngineError(
                        f"Invalid temperature addition: cannot add two absolute temperatures ({_format_clean_num_py(a['value'], prec)} K + {_format_clean_num_py(b['value'], prec)} K). Subtract temperatures to obtain a temperature difference (ΔT), or add a temperature difference.",
                        code="TEMPERATURE_ARITHMETIC_ERROR",
                    )
                return {
                    "value": a["value"] + b["value"],
                    "dim": dict(a["dim"]),
                    "tempKind": "delta" if (a_kind == "delta" and b_kind == "delta") else "absolute",
                }
            if a_kind == "absolute" and b_kind == "absolute":
                return {"value": a["value"] - b["value"], "dim": dict(a["dim"]), "tempKind": "delta"}
            if a_kind == "delta" and b_kind == "absolute":
                raise MathEngineError(
                    "Invalid temperature subtraction: cannot subtract an absolute temperature from a temperature difference (ΔT − T_abs).",
                    code="TEMPERATURE_ARITHMETIC_ERROR",
                )
            return {"value": a["value"] - b["value"], "dim": dict(a["dim"]), "tempKind": a_kind}
        return {"value": a["value"] + b["value"] if op == "+" else a["value"] - b["value"], "dim": dict(a["dim"]), "tempKind": None}

    def apply_spec_to_num(num_val: float, spec: Dict[str, Any], raw_num: str) -> Dict[str, Any]:
        if spec.get("affineDef"):
            offset = float(spec["affineDef"].get("offset", 0.0))
            si_k = num_val * float(spec["factor"]) + offset
            parsed_inputs.append({
                "rawText": f"{raw_num} {spec['displayLabel']}",
                "siText": f"{_format_clean_num_py(si_k, prec)} K",
                "dimensionName": "Temperature (Affine → Kelvin)",
            })
            return {"value": si_k, "dim": dict(spec["dim"]), "tempKind": "absolute"}
        si_v = num_val * float(spec["factor"])
        parsed_inputs.append({
            "rawText": f"{raw_num} {spec['displayLabel']}",
            "siText": f"{_format_clean_num_py(si_v, prec)} {_format_compound_si_unit_py(spec['dim'])}".strip(),
            "dimensionName": _describe_dim_name_py(spec["dim"]),
        })
        return {"value": si_v, "dim": dict(spec["dim"]), "tempKind": None}

    def can_start_unit(offset: int = 0) -> bool:
        t0 = peek(offset)
        if not t0:
            return False
        if t0["type"] == "unit":
            return True
        t1, t2 = peek(offset + 1), peek(offset + 2)
        return t0["type"] == "op" and t0["val"] == "(" and t1 is not None and t1["type"] == "unit" and t2 is not None and t2["type"] == "op" and t2["val"] == ")"

    def parse_unit_item() -> Dict[str, Any]:
        t = peek()
        if t and t["type"] == "unit":
            consume()
            base_spec = t["spec"]
        elif t and t["type"] == "op" and t["val"] == "(" and peek(1) and peek(1)["type"] == "unit" and peek(2) and peek(2)["type"] == "op" and peek(2)["val"] == ")":
            consume()
            u_tok = consume()
            consume()
            base_spec = u_tok["spec"]
        else:
            raise MathEngineError("Expected unit token.", code="INVALID_UNIT")
        factor = float(base_spec["factor"])
        dim = dict(base_spec["dim"])
        label = base_spec["displayLabel"]
        affine_def = base_spec.get("affineDef")
        nxt = peek()
        if nxt and nxt["type"] == "op" and nxt["val"] == "^":
            consume()
            exp_val = parse_unary_u()
            if not _is_dimensionless_py(exp_val["dim"]):
                raise MathEngineError("Exponent on a unit must be dimensionless.", code="DIMENSIONAL_MISMATCH")
            p = exp_val["value"]
            factor = factor ** p
            dim = _pow_dim_py(dim, p)
            if abs(p - 1.0) > 1e-9:
                label = f"{label}{_to_sup_num_py(p)}"
                affine_def = None
        return {"factor": factor, "dim": dim, "label": label, "affineDef": affine_def}

    def parse_primary_u() -> Dict[str, Any]:
        t = peek()
        if not t:
            raise MathEngineError("Unexpected end of physical expression.", code="SYNTAX_ERROR")
        if t["type"] == "num":
            consume()
            return {"value": t["val"], "dim": _zero_dim_py(), "tempKind": None}
        if t["type"] == "const":
            consume()
            return {"value": t["val"], "dim": _zero_dim_py(), "tempKind": None}
        if t["type"] == "unit":
            u = parse_unit_item()
            off = float(u["affineDef"].get("offset", 0.0)) if u["affineDef"] else 0.0
            return {"value": u["factor"] + off, "dim": u["dim"], "tempKind": "absolute" if u["affineDef"] else None}
        if t["type"] == "op" and t["val"] == "(":
            consume()
            inner = parse_expr_p()
            cl = peek()
            if not cl or cl["type"] != "op" or cl["val"] != ")":
                raise MathEngineError("Unclosed opening parenthesis '('.", code="UNBALANCED_DELIMITERS")
            consume()
            return inner
        if t["type"] == "fn":
            consume()
            op_tok = peek()
            if not op_tok or op_tok["type"] != "op" or op_tok["val"] != "(":
                raise MathEngineError(f"Expected '(' after function '{t['name']}'.", code="SYNTAX_ERROR")
            consume()
            args = [parse_expr_p()]
            while peek() and peek()["type"] == "op" and peek()["val"] == ",":
                consume()
                args.append(parse_expr_p())
            cl = peek()
            if not cl or cl["type"] != "op" or cl["val"] != ")":
                raise MathEngineError(f"Expected ')' closing '{t['name']}(...)'.", code="UNBALANCED_DELIMITERS")
            consume()
            fn = t["name"]
            a0 = args[0]
            if fn == "abs":
                return {"value": abs(a0["value"]), "dim": dict(a0["dim"]), "tempKind": a0.get("tempKind")}
            if fn in ("sqrt", "cbrt", "root"):
                root_ord = 2.0 if fn == "sqrt" else (3.0 if fn == "cbrt" else args[1]["value"])
                if not root_ord or not _py_math.isfinite(root_ord):
                    raise MathEngineError("Invalid root index.", code="INVALID_ROOT")
                if fn == "root" and len(args) > 1 and not _is_dimensionless_py(args[1]["dim"]):
                    raise MathEngineError("Root index must be dimensionless.", code="DIMENSIONAL_MISMATCH")
                if int(round(root_ord)) % 2 == 0 and a0["value"] < 0:
                    raise MathEngineError("Cannot take an even root of a negative physical quantity.", code="DOMAIN_ERROR")
                for k, exp_v in a0["dim"].items():
                    if abs(exp_v) > 1e-9 and abs((exp_v / root_ord) - round(exp_v / root_ord)) > 1e-6:
                        raise MathEngineError(
                            f"Cannot take {'square' if root_ord == 2 else f'{int(root_ord)}-th'} root of {_describe_dim_name_py(a0['dim'])} {_format_dim_sig_py(a0['dim'])}: resulting unit exponent for '{k}' would be fractional ({exp_v}/{root_ord}).",
                            code="DIMENSIONAL_MISMATCH",
                        )
                new_dim = _pow_dim_py(a0["dim"], 1.0 / root_ord)
                val = -((-a0["value"]) ** (1.0 / root_ord)) if a0["value"] < 0 else (a0["value"] ** (1.0 / root_ord))
                return {"value": val, "dim": new_dim, "tempKind": None}
            if fn in ("sin", "cos", "tan", "cot", "sec", "csc"):
                is_angle = _dims_equal_py(a0["dim"], _make_dim_py(A=1))
                if not _is_dimensionless_py(a0["dim"]) and not is_angle:
                    raise MathEngineError(
                        f"Trigonometric function {fn}() requires an Angle (rad/deg) or dimensionless input, got {_describe_dim_name_py(a0['dim'])}.",
                        code="DIMENSIONAL_MISMATCH",
                    )
                rad_val = a0["value"] if (is_angle or cfg.get("angleMode") != "degrees") else (a0["value"] * _py_math.pi / 180.0)
                trig_v = {
                    "sin": _py_math.sin,
                    "cos": _py_math.cos,
                    "tan": _py_math.tan,
                    "cot": lambda x: 1.0 / _py_math.tan(x),
                    "sec": lambda x: 1.0 / _py_math.cos(x),
                    "csc": lambda x: 1.0 / _py_math.sin(x),
                }[fn](rad_val)
                return {"value": trig_v, "dim": _zero_dim_py(), "tempKind": None}
            if not _is_dimensionless_py(a0["dim"]):
                raise MathEngineError(
                    f"Function {fn}() requires a dimensionless argument, got {_describe_dim_name_py(a0['dim'])} {_format_dim_sig_py(a0['dim'])}.",
                    code="DIMENSIONAL_MISMATCH",
                )
            scalar_map = {
                "ln": _py_math.log,
                "log": lambda x: (_py_math.log(x, args[1]["value"]) if len(args) > 1 else _py_math.log10(x)),
                "exp": _py_math.exp,
                "floor": lambda x: float(_py_math.floor(x)),
                "ceil": lambda x: float(_py_math.ceil(x)),
                "round": lambda x: float(round(x)),
                "asin": _py_math.asin,
                "acos": _py_math.acos,
                "atan": _py_math.atan,
            }
            if fn in scalar_map:
                return {"value": scalar_map[fn](a0["value"]), "dim": _zero_dim_py(), "tempKind": None}
        raise MathEngineError(f"Unexpected token '{t.get('raw', t)}' in physical expression.", code="SYNTAX_ERROR")

    def parse_power_u() -> Dict[str, Any]:
        base = parse_primary_u()
        nxt = peek()
        if nxt and nxt["type"] == "op" and nxt["val"] == "^":
            consume()
            exp = parse_unary_u()
            if not _is_dimensionless_py(exp["dim"]):
                raise MathEngineError(
                    f"Exponent must be dimensionless, got {_describe_dim_name_py(exp['dim'])} {_format_dim_sig_py(exp['dim'])}.",
                    code="DIMENSIONAL_MISMATCH",
                )
            base = {"value": base["value"] ** exp["value"], "dim": _pow_dim_py(base["dim"], exp["value"]), "tempKind": None}
        return base

    def parse_quantity_u() -> Dict[str, Any]:
        base = parse_power_u()
        if _is_dimensionless_py(base["dim"]) and can_start_unit(0):
            first = parse_unit_item()
            tot_factor = first["factor"]
            tot_dim = first["dim"]
            comb_label = first["label"]
            affine_def = first["affineDef"]
            is_compound = False
            while True:
                nxt = peek()
                if nxt and nxt["type"] == "op" and nxt["val"] in ("/", "*") and can_start_unit(1):
                    consume()
                    rhs_u = parse_unit_item()
                    is_compound = True
                    affine_def = None
                    if nxt["val"] == "/":
                        tot_factor /= rhs_u["factor"]
                        tot_dim = _div_dims_py(tot_dim, rhs_u["dim"])
                        comb_label = f"{comb_label}/{rhs_u['label']}"
                    else:
                        tot_factor *= rhs_u["factor"]
                        tot_dim = _mul_dims_py(tot_dim, rhs_u["dim"])
                        comb_label = f"{comb_label}·{rhs_u['label']}"
                else:
                    break
            spec_out = {"factor": tot_factor, "dim": tot_dim, "displayLabel": comb_label, "affineDef": affine_def if not is_compound else None}
            return apply_spec_to_num(base["value"], spec_out, _format_clean_num_py(base["value"], prec))
        return base

    def parse_unary_u() -> Dict[str, Any]:
        t = peek()
        if t and t["type"] == "op" and t["val"] in ("+", "-"):
            consume()
            inner = parse_unary_u()
            if t["val"] == "-":
                return {"value": -inner["value"], "dim": dict(inner["dim"]), "tempKind": inner.get("tempKind")}
            return inner
        return parse_quantity_u()

    def parse_term_u() -> Dict[str, Any]:
        left = parse_unary_u()
        while True:
            t = peek()
            if t and t["type"] == "op" and t["val"] in ("*", "/"):
                consume()
                right = parse_unary_u()
                if t["val"] == "/":
                    if abs(right["value"]) < 1e-15:
                        raise MathEngineError("Division by zero in physical calculation.", code="DIVISION_BY_ZERO")
                    nd = _div_dims_py(left["dim"], right["dim"])
                    left = {
                        "value": left["value"] / right["value"],
                        "dim": nd,
                        "tempKind": left.get("tempKind") if _dims_equal_py(nd, _make_dim_py(Theta=1)) else None,
                    }
                else:
                    nd = _mul_dims_py(left["dim"], right["dim"])
                    left = {
                        "value": left["value"] * right["value"],
                        "dim": nd,
                        "tempKind": (left.get("tempKind") or right.get("tempKind")) if _dims_equal_py(nd, _make_dim_py(Theta=1)) else None,
                    }
            elif t and (t["type"] in ("unit", "fn", "const") or (t["type"] == "op" and t["val"] == "(")):
                right = parse_unary_u()
                nd = _mul_dims_py(left["dim"], right["dim"])
                left = {
                    "value": left["value"] * right["value"],
                    "dim": nd,
                    "tempKind": (left.get("tempKind") or right.get("tempKind")) if _dims_equal_py(nd, _make_dim_py(Theta=1)) else None,
                }
            else:
                break
        return left

    def parse_expr_p() -> Dict[str, Any]:
        left = parse_term_u()
        while True:
            t = peek()
            if t and t["type"] == "op" and t["val"] in ("+", "-"):
                consume()
                right = parse_term_u()
                left = add_phys(left, right, t["val"])
            else:
                break
        return left

    result_val = parse_expr_p()
    if idx < len(tokens):
        leftover = tokens[idx]
        raise MathEngineError(f"Unexpected trailing token '{leftover.get('raw', leftover)}'.", code="SYNTAX_ERROR")

    auto_si_unit = _format_compound_si_unit_py(result_val["dim"])
    dim_name = _describe_dim_name_py(result_val["dim"])
    dim_sig = _format_dim_sig_py(result_val["dim"])
    compatible = _get_compatible_units_py(result_val["dim"])
    is_delta_temp = _dims_equal_py(result_val["dim"], _make_dim_py(Theta=1)) and result_val.get("tempKind") == "delta"

    out_val = result_val["value"]
    out_label = auto_si_unit
    out_selected_id = auto_si_unit

    if u_mode == "custom" and req_target:
        target_spec = parse_unit_spec_py(req_target)
        if not _dims_equal_py(target_spec["dim"], result_val["dim"]):
            raise MathEngineError(
                f"Cannot convert {dim_name} ({auto_si_unit or '1'}) to '{req_target}' ({_describe_dim_name_py(target_spec['dim'])}): incompatible physical dimensions.",
                code="UNIT_CONVERSION_ERROR",
            )
        if target_spec.get("affineDef"):
            if is_delta_temp:
                out_val = result_val["value"] / float(target_spec["factor"])
                out_label = f"{target_spec['displayLabel']} (ΔT)"
            else:
                offset = float(target_spec["affineDef"].get("offset", 0.0))
                out_val = (result_val["value"] - offset) / float(target_spec["factor"])
                out_label = target_spec["displayLabel"]
        else:
            out_val = result_val["value"] / float(target_spec["factor"])
            out_label = target_spec["displayLabel"]
        out_selected_id = req_target
    elif is_delta_temp:
        out_label = "K (ΔT)"

    clean_num_str = _format_clean_num_py(out_val, prec)
    frac_part = _to_fraction_approx_py(out_val)
    final_answer = f"{clean_num_str} {out_label}" if out_label else clean_num_str
    final_latex = f"{clean_num_str}\\;{_format_unit_latex_py(out_label)}" if out_label else clean_num_str
    fraction_answer = (f"{frac_part} {out_label}" if out_label else frac_part) if frac_part else None

    raw_spaced = re.sub(r"\[([^\]]+)\]", lambda m: f" {_format_unit_pretty_py(m.group(1))} ", raw_input)
    raw_spaced = re.sub(r"\s+\)", ")", re.sub(r"\(\s+", "(", re.sub(r"\s+", " ", raw_spaced))).strip()
    clean_input_display = to_math_display_py(raw_spaced)

    steps: List[Dict[str, Any]] = []
    if parsed_inputs:
        uniq_map: Dict[str, Dict[str, str]] = {}
        for item in parsed_inputs:
            uniq_map[f"{item['rawText']}=>{item['siText']}"] = item
        uniq_inputs = list(uniq_map.values())
        steps.append(make_step(
            1,
            "Identify Physical Quantities & Dimensions",
            ", ".join(f"{q['rawText']} [{q['dimensionName']}]" for q in uniq_inputs),
            clean_input_display,
            f"\\text{{{clean_input_display}}}",
            rule="Dimensional Tagging",
        ))
        converted_only = [q for q in uniq_inputs if q["rawText"] != q["siText"]]
        if converted_only:
            steps.append(make_step(
                len(steps) + 1,
                "Convert Input Units to Base SI",
                " ; ".join(f"{q['rawText']} = {q['siText']}" for q in converted_only),
                " | ".join(f"{q['rawText']} → {q['siText']}" for q in converted_only),
                r",\; ".join(f"\\text{{{q['rawText']}}} \\rightarrow \\text{{{q['siText']}}}" for q in converted_only),
                rule="SI Normalization",
            ))

    auto_display = f"{_format_clean_num_py(result_val['value'], prec)} {'K (ΔT)' if is_delta_temp else auto_si_unit}" if auto_si_unit else _format_clean_num_py(result_val["value"], prec)
    full_dim_label = dim_name if dim_sig in dim_name else f"{dim_name} {dim_sig}"
    steps.append(make_step(
        len(steps) + 1,
        "Evaluate & Resolve Output Dimension",
        f"Combine magnitudes in SI units and resolve resulting dimension {dim_sig}{' (temperature difference ΔT)' if is_delta_temp else ''}.",
        auto_display,
        f"{_format_clean_num_py(result_val['value'], prec)}\\;{_format_unit_latex_py('K (ΔT)' if is_delta_temp else auto_si_unit)}" if auto_si_unit else _format_clean_num_py(result_val["value"], prec),
        rule=full_dim_label,
    ))
    if u_mode == "custom" and req_target:
        steps.append(make_step(
            len(steps) + 1,
            f"Convert to Custom Unit ({out_label})",
            f"Convert {auto_display} to target unit {out_label}.",
            final_answer,
            final_latex,
            rule="Temperature Interval Scaling" if is_delta_temp else "Unit Conversion",
        ))

    if cfg.get("stepDetailLevel") == "compact" and steps:
        steps = [steps[-1]]

    concepts: List[Dict[str, str]] = [
        {"label": f"Dimensional Analysis {dim_sig}", "category": "units"},
        {"label": dim_name, "category": "units"},
    ]
    if u_mode == "custom" or any(q["rawText"] != q["siText"] for q in parsed_inputs):
        concepts.append({"label": "Unit Conversion", "category": "units"})

    warnings = ["Result represents a temperature difference (ΔT), not an absolute thermometer reading."] if is_delta_temp else []
    return {
        "success": True,
        "original_expression": raw_input.strip(),
        "normalized_expression": raw_input.strip(),
        "parsed_expression": clean_input_display,
        "display_expression": clean_input_display,
        "latex_expression": clean_input_display,
        "problem_type": "physical_units",
        "problem_type_label": "Physical Quantity & Units",
        "available_operations": [{"id": "auto", "label": "Evaluate Units", "description": "Compute with dimensional analysis and unit conversion"}],
        "selected_operation": "auto",
        "final_answer": final_answer,
        "final_display": final_answer,
        "final_latex": final_latex,
        "fraction_answer": fraction_answer,
        "steps": steps,
        "concepts": concepts,
        "warnings": warnings,
        "unit_info": {
            "dimensionLabel": full_dim_label,
            "autoUnit": auto_si_unit or "1",
            "selectedUnit": out_selected_id or auto_si_unit or "1",
            "unitMode": u_mode,
            "compatibleUnits": compatible,
            "baseSiValue": result_val["value"],
            "baseSiUnit": auto_si_unit or "1",
            "tempKind": result_val.get("tempKind"),
        },
        "graph": None,
    }


# ==============================================================================
# 6. ORCHESTRATOR & FLASK APPLICATION
# ==============================================================================

app = Flask(__name__, template_folder=str(BASE_DIR / "templates"), static_folder=str(BASE_DIR / "static"))


@app.errorhandler(MathEngineError)
def handle_math_engine_error(exc: MathEngineError):
    return jsonify({"success": False, "error": exc.message, "code": exc.code, "warnings": exc.warnings}), exc.status_code


@app.errorhandler(404)
def handle_not_found(_exc):
    return jsonify({"success": False, "error": "Endpoint not found.", "code": "NOT_FOUND"}), 404


@app.errorhandler(500)
def handle_internal_error(exc: Exception):
    logger.exception("Unhandled server error: %s", exc)
    return jsonify({"success": False, "error": "An internal error occurred in MAC TENSOR.", "code": "INTERNAL_ERROR"}), 500


def _json_payload() -> Dict[str, Any]:
    if request.content_type and "multipart/form-data" in request.content_type:
        return request.form.to_dict()
    data = request.get_json(silent=True)
    if isinstance(data, dict):
        return data
    if request.form:
        return request.form.to_dict()
    return {}


def parse_and_solve(
    raw_input: str,
    operation: str = "auto",
    settings: Optional[Dict[str, Any]] = None,
    include_graph: bool = True,
    substitutions: str = "",
    unit_mode: str = "auto",
    target_unit: str = "",
) -> Dict[str, Any]:
    start_ts = time.perf_counter()
    cfg = settings or load_settings()
    prec = int(cfg.get("decimalPrecision", 6))
    frac_mode = str(cfg.get("fractionDisplay", "exact"))
    timeout_sec = float(cfg.get("calculationTimeoutSec", 8.0))
    max_len = int(cfg.get("maxExpressionLength", 2000))
    implicit_mult = bool(cfg.get("implicitMultiplication", True))

    cache_key = json.dumps(
        {
            "raw": raw_input.strip(),
            "op": operation,
            "prec": prec,
            "frac": frac_mode,
            "ans": cfg.get("answerMode"),
            "ver": cfg.get("showVerification"),
            "imp": implicit_mult,
            "subs": substitutions.strip(),
            "unit_mode": unit_mode,
            "target_unit": target_unit.strip(),
        },
        sort_keys=True,
    )
    cached = _cache_get(cache_key)
    if cached is not None:
        cached["meta"]["cached"] = True
        return cached

    def _compute() -> Dict[str, Any]:
        if detect_unit_expression_py(raw_input):
            return solve_unit_expression_py(raw_input, cfg, unit_mode=unit_mode, target_unit=target_unit)
        normalized = normalize_math_text(raw_input, max_len=max_len)
        struct = parse_problem_structure(normalized, implicit_mult=implicit_mult)
        kind = struct["kind"]
        chosen_op = operation if operation and operation != "auto" else "auto"

        if kind == "vector_operation":
            ptype, available_ops = detect_problem_type(normalized, "vector_operation")
            op_name = struct["vector_operation"] if chosen_op == "auto" else chosen_op
            res = analyze_vector_pair_op(struct["vector_a"], struct["vector_b"], op_name, cfg)
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": normalized,
                "latex_expression": normalized,
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": op_name,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": None,
            }

        if kind == "matrix":
            mat = struct["matrix"]
            ptype, available_ops = detect_problem_type(normalized, "matrix")
            res = analyze_matrix_op(mat, chosen_op, cfg)
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": format_expr(mat, prec, frac_mode),
                "latex_expression": format_latex(mat),
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": chosen_op,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": None,
            }

        if kind == "vector":
            vec = struct["vector"]
            ptype, available_ops = detect_problem_type(normalized, "vector")
            res = analyze_vector_op(vec, chosen_op, cfg)
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": format_expr(list(vec), prec, frac_mode),
                "latex_expression": format_latex(vec),
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": chosen_op,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": None,
            }

        if kind == "system":
            eqs = struct["equations"]
            ptype, available_ops = detect_problem_type(normalized, "system", equations=eqs)
            res = solve_system_op(eqs, chosen_op, cfg)
            parsed_repr = " ; ".join(f"{format_expr(l, prec, frac_mode)} = {format_expr(r, prec, frac_mode)}" for l, r in eqs)
            latex_repr = r"\begin{cases}" + "\\".join(fr"{format_latex(l)} &= {format_latex(r)}" for l, r in eqs) + r"\end{cases}"
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": parsed_repr,
                "latex_expression": latex_repr,
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": chosen_op,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": None,
            }

        if kind == "inequality":
            lhs, rhs, rel_op = struct["lhs"], struct["rhs"], struct["rel_op"]
            ptype, available_ops = detect_problem_type(normalized, "inequality", lhs=lhs, rhs=rhs, rel_op=rel_op)
            if chosen_op not in ("auto", "interval", "graph"):
                raise MathEngineError(f"Unsupported inequality operation '{chosen_op}'.", code="UNSUPPORTED_OPERATION")
            res = solve_inequality_op(lhs, rhs, rel_op, cfg)
            vars_f = extract_variables(lhs - rhs)
            graph_data = (
                build_graph_payload(lhs, rhs=rhs, rel_op=rel_op, var=vars_f[0] if vars_f else None, title=f"Inequality: {raw_input.strip()}")
                if include_graph
                else None
            )
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": f"{format_expr(lhs, prec, frac_mode)} {rel_op} {format_expr(rhs, prec, frac_mode)}",
                "latex_expression": f"{format_latex(lhs)} {rel_op} {format_latex(rhs)}",
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": chosen_op,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": graph_data,
            }

        if kind == "equation":
            lhs, rhs = struct["lhs"], struct["rhs"]
            ptype, available_ops = detect_problem_type(normalized, "equation", lhs=lhs, rhs=rhs, rel_op="=")
            if chosen_op not in ("auto", "solve", "graph", "roots", "line_info", "discriminant", "quadratic_formula", "complete_square", "factor"):
                raise MathEngineError(f"Extended equation operation '{chosen_op}' handled client-side.", code="UNSUPPORTED_OPERATION")
            if ptype == "linear_equation" and chosen_op == "line_info":
                res = analyze_line_op(lhs, rhs, cfg)
            elif chosen_op == "roots":
                vars_f = extract_variables(lhs - rhs)
                if not vars_f:
                    raise MathEngineError("Equation has no variable to solve for roots.", code="NO_VARIABLE")
                roots = sp.solve(sp.Eq(lhs, rhs), vars_f[0])
                ans_s = format_expr(roots, prec, frac_mode) if roots else "No roots"
                res = {
                    "final_answer": ans_s,
                    "final_latex": format_latex(roots),
                    "steps": [make_step(1, "Roots of Equation", f"Solve {format_expr(lhs - rhs, prec, frac_mode)} = 0 for {vars_f[0].name}.", ans_s, format_latex(roots), rule="Root Finding")],
                    "warnings": [],
                }
            else:
                res = solve_equation_op(lhs, rhs, chosen_op, cfg)
            vars_f = extract_variables(lhs - rhs)
            graph_data = (
                build_graph_payload(lhs, rhs=rhs, rel_op="=", var=vars_f[0] if vars_f else None, title=f"Graph: {raw_input.strip()}")
                if include_graph and vars_f
                else None
            )
            return {
                "success": True,
                "original_expression": raw_input.strip(),
                "normalized_expression": normalized,
                "parsed_expression": f"{format_expr(lhs, prec, frac_mode)} = {format_expr(rhs, prec, frac_mode)}",
                "latex_expression": f"{format_latex(lhs)} = {format_latex(rhs)}",
                "problem_type": ptype,
                "available_operations": available_ops,
                "selected_operation": chosen_op,
                "final_answer": res["final_answer"],
                "final_latex": res["final_latex"],
                "steps": res["steps"],
                "warnings": res["warnings"],
                "graph": graph_data,
            }

        expr = struct["expr"]
        ptype, available_ops = detect_problem_type(normalized, "expression", lhs=expr)
        vars_f = extract_variables(expr)

        if chosen_op == "domain_range":
            res = analyze_function_op(expr, chosen_op, cfg)
        elif chosen_op == "asymptotes":
            res = analyze_asymptotes(expr, cfg)
        elif chosen_op == "poly_info" or (ptype == "polynomial" and chosen_op == "auto"):
            res = analyze_polynomial(expr, cfg)
        elif ptype == "rational_expression" and chosen_op in ("auto", "simplify", "factor", "poly_division"):
            res = analyze_fractions(expr, chosen_op, cfg)
        elif ptype == "radical_expression" and chosen_op in ("auto", "rationalize"):
            res = analyze_radicals(expr, chosen_op, cfg)
        elif ptype == "logarithmic_expression" and chosen_op in ("auto", "expand"):
            res = analyze_logarithms(expr, chosen_op, cfg)
        elif ptype == "complex_number" and chosen_op in ("auto", "conjugate"):
            res = analyze_complex(expr, chosen_op, cfg)
        elif ptype == "sequence" and chosen_op in ("auto", "nth_term", "sum_n", "sum", "partial_sum"):
            res = analyze_sequence(expr, chosen_op, cfg, raw_text=normalized)
        else:
            res = solve_expression_op(expr, chosen_op, cfg)

        assignment_steps = struct.get("assignments", [])
        if assignment_steps:
            definition_steps = [
                make_step(i + 1, f"Define {symbol}", "Store the assigned value of this indexed or named variable.",
                          f"{symbol} = {format_expr(value, prec, frac_mode)}",
                          f"{format_latex(symbol)} = {format_latex(value)}", rule="Variable Assignment")
                for i, (symbol, value) in enumerate(assignment_steps)
            ]
            definition_steps.append(make_step(
                len(definition_steps) + 1, "Substitute Definitions",
                "Replace each defined variable in the requested expression, then evaluate symbolically.",
                format_expr(expr, prec, frac_mode), format_latex(expr), rule="Substitution"
            ))
            res["steps"] = definition_steps + [dict(step=st["step"] + len(definition_steps), **{k: v for k, v in st.items() if k != "step"}) for st in res.get("steps", [])]

        graph_data = (
            build_graph_payload(expr, var=vars_f[0] if vars_f else None, title=f"Graph: {raw_input.strip()}")
            if include_graph and vars_f
            else None
        )
        return {
            "success": True,
            "original_expression": raw_input.strip(),
            "normalized_expression": normalized,
            "parsed_expression": format_expr(expr, prec, frac_mode),
            "latex_expression": format_latex(expr),
            "problem_type": ptype,
            "available_operations": available_ops,
            "selected_operation": chosen_op,
            "final_answer": res["final_answer"],
            "final_latex": res["final_latex"],
            "steps": res["steps"],
            "warnings": res["warnings"],
            "graph": graph_data,
        }

    payload = run_with_timeout(_compute, timeout_sec)
    if payload.get("problem_type") != "physical_units":
        try:
            norm_c = normalize_math_text(raw_input, max_len=max_len)
            st_c = parse_problem_structure(norm_c, implicit_mult=implicit_mult)
            c_exprs: List[sp.Expr] = []
            if st_c["kind"] == "expression":
                c_exprs = [st_c["expr"]]
            elif st_c["kind"] in ("equation", "inequality"):
                c_exprs = [st_c["lhs"], st_c["rhs"]]
            elif st_c["kind"] == "system":
                for l_e, r_e in st_c["equations"]:
                    c_exprs.extend([l_e, r_e])
            payload["concepts"] = detect_concepts(st_c["kind"], payload.get("problem_type", "expression"), payload.get("selected_operation", "auto"), c_exprs)

            subs_map = parse_substitutions_text(substitutions, implicit_mult=implicit_mult)
            if subs_map and payload.get("final_answer"):
                target_sub = None
                if st_c["kind"] == "expression":
                    target_sub = st_c["expr"]
                    sel_op = payload.get("selected_operation", "auto")
                    v0 = (extract_variables(target_sub) or [sp.Symbol("x", real=True)])[0]
                    if sel_op == "derivative":
                        target_sub = sp.diff(target_sub, v0)
                    elif sel_op == "integral":
                        target_sub = sp.integrate(target_sub, v0)
                    elif sel_op == "factor":
                        target_sub = sp.factor(target_sub)
                    elif sel_op == "expand":
                        target_sub = sp.expand(target_sub)
                    else:
                        target_sub = sp.simplify(target_sub)
                elif st_c["kind"] == "equation":
                    target_sub = sp.simplify(st_c["lhs"] - st_c["rhs"])
                if target_sub is not None:
                    sub_val = sp.simplify(target_sub.subs(subs_map, simultaneous=True))
                    sub_txt = format_expr(sub_val, prec, frac_mode)
                    sub_ltx = format_latex(sub_val)
                    if not sub_val.free_symbols and sub_val.is_rational is not True:
                        try:
                            approx = sub_val.evalf(prec)
                            if str(approx) != sub_txt:
                                sub_txt = f"{sub_txt} (≈ {approx})"
                        except Exception:
                            pass
                    sub_desc = ", ".join(f"{k.name} = {format_expr(v, prec, frac_mode)}" for k, v in subs_map.items())
                    payload["evaluated_at"] = {"point": sub_desc, "exact": sub_txt, "latex": sub_ltx}
                    payload.setdefault("steps", []).append(
                        make_step(
                            len(payload.get("steps", [])) + 1,
                            f"Evaluate at ({sub_desc})",
                            f"Substitute {sub_desc} into the expression and simplify.",
                            sub_txt,
                            sub_ltx,
                            rule="Point Evaluation",
                        )
                    )
        except MathEngineError:
            raise
        except Exception as exc:
            payload.setdefault("warnings", []).append(f"Point evaluation notice: {exc}")

    elapsed_ms = round((time.perf_counter() - start_ts) * 1000.0, 2)
    ptype_val = str(payload.get("problem_type") or "expression")
    payload["problem_type_label"] = PROBLEM_TYPE_LABELS.get(ptype_val, ptype_val.replace("_", " ").title())
    if not payload.get("display_expression"):
        payload["display_expression"] = to_math_display_py(payload.get("parsed_expression") or payload.get("original_expression") or "")
    if not payload.get("final_display"):
        payload["final_display"] = to_math_display_py(payload.get("final_answer") or "")
    ans_raw = str(payload.get("final_answer") or "").strip()
    if payload.get("problem_type") != "physical_units":
        if re.search(r"-?\d+\.\d+", ans_raw):
            def _dec_to_frac(m_obj: re.Match[str]) -> str:
                try:
                    r = sp.Rational(m_obj.group(0)).limit_denominator(10000)
                    return f"{r.p}/{r.q}" if r.q > 1 else str(r.p)
                except Exception:
                    return m_obj.group(0)
            frac_str = re.sub(r"-?\d+\.\d+", _dec_to_frac, ans_raw)
            if frac_str != ans_raw:
                payload["fraction_answer"] = frac_str
        elif "/" in ans_raw and not re.search(r"[A-Za-z]", ans_raw):
            try:
                approx_val = float(sp.sympify(ans_raw).evalf(prec))
                approx_s = f"{approx_val:.{prec}g}"
                if approx_s != ans_raw:
                    payload["approximate_answer"] = approx_s
            except Exception:
                pass
    if payload.get("graph") and isinstance(payload["graph"], dict) and not payload["graph"].get("kind"):
        payload["graph"]["kind"] = "multi2d" if len(payload["graph"].get("traces", [])) > 1 else "function2d"
    payload["meta"] = {
        "engine": "MAC TENSOR Dimensional Analysis Engine" if payload.get("problem_type") == "physical_units" else "MAC TENSOR SymPy + NumPy Symbolic Engine",
        "elapsed_ms": elapsed_ms,
        "cached": False,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    _cache_set(cache_key, payload)
    return payload


def _solve_with_forced_op(forced_op: str, save_history_default: bool = True):
    payload = _json_payload()
    expr_str = payload.get("expression") or payload.get("input") or ""
    op = payload.get("operation") or forced_op
    include_graph = bool(payload.get("include_graph", True))
    save_hist = bool(payload.get("save_history", save_history_default))
    workspace = str(payload.get("workspace") or "Algebra Session 01")
    subject = str(payload.get("subject") or "Algebra")
    folder_name = str(payload.get("folder_name") or "General")
    structured_json = payload.get("structured_json") if isinstance(payload.get("structured_json"), str) else None

    cfg = load_settings()
    subs_str = str(payload.get("substitutions") or "")
    u_mode = str(payload.get("unit_mode") or "auto")
    t_unit = str(payload.get("target_unit") or "")
    result = parse_and_solve(
        expr_str,
        operation=op,
        settings=cfg,
        include_graph=include_graph,
        substitutions=subs_str,
        unit_mode=u_mode,
        target_unit=t_unit,
    )

    history_item = None
    if save_hist:
        history_item = db_save_history_record(
            {
                "workspace": workspace,
                "subject": subject,
                "original_expression": result["original_expression"],
                "parsed_expression": result["parsed_expression"],
                "display_expression": result.get("display_expression", result["parsed_expression"]),
                "latex_expression": result["latex_expression"],
                "structured_json": structured_json,
                "problem_type": result["problem_type"],
                "operation": result["selected_operation"],
                "final_answer": result["final_answer"],
                "final_display": result.get("final_display", result["final_answer"]),
                "final_latex": result["final_latex"],
                "steps": result["steps"],
                "concepts": result.get("concepts", []),
                "warnings": result["warnings"],
                "graph": result.get("graph"),
                "folder_name": folder_name,
            }
        )
    result["history_record"] = history_item
    return jsonify(result)


# ==============================================================================
# 7. SQLITE PERSISTENCE (HISTORY & FOLDERS)
# ==============================================================================

def init_db() -> None:
    conn = sqlite3.connect(str(DB_PATH))
    try:
        cur = conn.cursor()
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            )
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS history (
                id TEXT PRIMARY KEY,
                workspace TEXT NOT NULL DEFAULT 'Algebra Session 01',
                subject TEXT NOT NULL DEFAULT 'Algebra',
                original_expression TEXT NOT NULL,
                parsed_expression TEXT NOT NULL,
                display_expression TEXT NOT NULL DEFAULT '',
                latex_expression TEXT NOT NULL,
                structured_json TEXT,
                problem_type TEXT NOT NULL,
                operation TEXT NOT NULL,
                final_answer TEXT NOT NULL,
                final_display TEXT NOT NULL DEFAULT '',
                final_latex TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                concepts_json TEXT NOT NULL DEFAULT '[]',
                warnings_json TEXT NOT NULL,
                graph_json TEXT,
                favorite INTEGER NOT NULL DEFAULT 0,
                folder_name TEXT NOT NULL DEFAULT 'General',
                created_at TEXT NOT NULL
            )
            """
        )
        cur.execute("PRAGMA table_info(history)")
        existing_cols = {row[1] for row in cur.fetchall()}
        for col_name, col_def in [
            ("display_expression", "TEXT NOT NULL DEFAULT ''"),
            ("final_display", "TEXT NOT NULL DEFAULT ''"),
            ("structured_json", "TEXT"),
            ("concepts_json", "TEXT NOT NULL DEFAULT '[]'"),
        ]:
            if col_name not in existing_cols:
                cur.execute(f"ALTER TABLE history ADD COLUMN {col_name} {col_def}")
        cur.execute(
            "INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)",
            ("folder-general", "General", datetime.now(timezone.utc).isoformat()),
        )
        cur.execute("CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC)")
        cur.execute("CREATE INDEX IF NOT EXISTS idx_history_fav ON history(favorite)")
        conn.commit()
    finally:
        conn.close()


def db_save_history_record(record: Dict[str, Any]) -> Dict[str, Any]:
    init_db()
    rec_id = record.get("id") or f"prob-{uuid.uuid4().hex[:12]}"
    now_iso = record.get("created_at") or datetime.now(timezone.utc).isoformat()
    folder_name = (record.get("folder_name") or "General").strip() or "General"

    conn = sqlite3.connect(str(DB_PATH))
    try:
        cur = conn.cursor()
        cur.execute(
            "INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)",
            (f"folder-{uuid.uuid4().hex[:8]}", folder_name, now_iso),
        )
        cur.execute(
            """
            INSERT OR REPLACE INTO history (
                id, workspace, subject, original_expression, parsed_expression,
                display_expression, latex_expression, structured_json, problem_type,
                operation, final_answer, final_display, final_latex, steps_json,
                concepts_json, warnings_json, graph_json, favorite, folder_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                record.get("workspace", "Algebra Session 01"),
                record.get("subject", "Algebra"),
                record.get("original_expression", ""),
                record.get("parsed_expression", ""),
                record.get("display_expression") or record.get("parsed_expression") or record.get("original_expression", ""),
                record.get("latex_expression", ""),
                record.get("structured_json"),
                record.get("problem_type", "expression"),
                record.get("operation", "auto"),
                record.get("final_answer", ""),
                record.get("final_display") or record.get("final_answer", ""),
                record.get("final_latex", ""),
                json.dumps(record.get("steps", []), ensure_ascii=False),
                json.dumps(record.get("concepts", []), ensure_ascii=False),
                json.dumps(record.get("warnings", []), ensure_ascii=False),
                json.dumps(record.get("graph"), ensure_ascii=False) if record.get("graph") is not None else None,
                1 if record.get("favorite") else 0,
                folder_name,
                now_iso,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    saved = db_get_history_record(rec_id)
    return saved or {}


def _row_to_history_dict(row: sqlite3.Row | Tuple[Any, ...]) -> Dict[str, Any]:
    d = dict(row) if isinstance(row, sqlite3.Row) else {
        "id": row[0],
        "workspace": row[1],
        "subject": row[2],
        "original_expression": row[3],
        "parsed_expression": row[4],
        "display_expression": row[5],
        "latex_expression": row[6],
        "structured_json": row[7],
        "problem_type": row[8],
        "operation": row[9],
        "final_answer": row[10],
        "final_display": row[11],
        "final_latex": row[12],
        "steps_json": row[13],
        "concepts_json": row[14],
        "warnings_json": row[15],
        "graph_json": row[16],
        "favorite": row[17],
        "folder_name": row[18],
        "created_at": row[19],
    }
    return {
        "id": d["id"],
        "workspace": d["workspace"],
        "subject": d["subject"],
        "original_expression": d["original_expression"],
        "parsed_expression": d["parsed_expression"],
        "display_expression": d.get("display_expression") or d["parsed_expression"] or d["original_expression"],
        "latex_expression": d["latex_expression"],
        "structured_json": d.get("structured_json"),
        "problem_type": d["problem_type"],
        "operation": d["operation"],
        "final_answer": d["final_answer"],
        "final_display": d.get("final_display") or d["final_answer"],
        "final_latex": d["final_latex"],
        "steps": json.loads(d.get("steps_json") or "[]"),
        "concepts": json.loads(d.get("concepts_json") or "[]"),
        "warnings": json.loads(d.get("warnings_json") or "[]"),
        "graph": json.loads(d["graph_json"]) if d.get("graph_json") else None,
        "favorite": bool(d["favorite"]),
        "folder_name": d["folder_name"],
        "created_at": d["created_at"],
    }


def db_get_history_record(rec_id: str) -> Optional[Dict[str, Any]]:
    init_db()
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    try:
        cur = conn.cursor()
        cur.execute("SELECT * FROM history WHERE id = ?", (rec_id,))
        row = cur.fetchone()
        return _row_to_history_dict(row) if row else None
    finally:
        conn.close()


def db_list_history(
    search: str = "",
    favorite_only: bool = False,
    folder_name: str = "",
    limit: int = 100,
) -> Dict[str, Any]:
    init_db()
    clauses: List[str] = []
    params: List[Any] = []

    if search.strip():
        q = f"%{search.strip()}%"
        clauses.append("(original_expression LIKE ? OR final_answer LIKE ? OR problem_type LIKE ?)")
        params.extend([q, q, q])

    if favorite_only:
        clauses.append("favorite = 1")

    if folder_name.strip() and folder_name.strip().lower() != "all":
        clauses.append("folder_name = ?")
        params.append(folder_name.strip())

    where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    safe_limit = max(1, min(500, int(limit or 100)))

    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    try:
        cur = conn.cursor()
        cur.execute(f"SELECT * FROM history {where_sql} ORDER BY created_at DESC LIMIT ?", [*params, safe_limit])
        rows = cur.fetchall()
        cur.execute("SELECT name FROM folders ORDER BY name ASC")
        folders = [r[0] for r in cur.fetchall()]
        return {"items": [_row_to_history_dict(r) for r in rows], "folders": folders}
    finally:
        conn.close()


def db_update_history_record(rec_id: str, updates: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    existing = db_get_history_record(rec_id)
    if not existing:
        return None
    if "favorite" in updates:
        existing["favorite"] = bool(updates["favorite"])
    if "folder_name" in updates and str(updates["folder_name"]).strip():
        existing["folder_name"] = str(updates["folder_name"]).strip()
    return db_save_history_record(existing)


def db_delete_history(rec_id: Optional[str] = None, clear_all: bool = False) -> Dict[str, Any]:
    init_db()
    conn = sqlite3.connect(str(DB_PATH))
    try:
        cur = conn.cursor()
        if clear_all:
            cur.execute("DELETE FROM history")
            conn.commit()
            return {"deleted": "all"}
        if rec_id:
            cur.execute("DELETE FROM history WHERE id = ?", (rec_id,))
            conn.commit()
            return {"deleted": rec_id}
        return {"deleted": None}
    finally:
        conn.close()


# ==============================================================================
# 8. ROUTES & SERVER ENTRYPOINT
# ==============================================================================

@app.route("/")
def index():
    return send_from_directory(str(BASE_DIR / "templates"), "index.html")


@app.route("/statics/<path:filename>")
def statics_files(filename: str):
    statics_dir = BASE_DIR / "statics"
    static_dir = BASE_DIR / "static"
    if (statics_dir / filename).exists():
        return send_from_directory(str(statics_dir), filename)
    return send_from_directory(str(static_dir), filename)


@app.route("/static/<path:filename>")
def static_files(filename: str):
    static_dir = BASE_DIR / "static"
    statics_dir = BASE_DIR / "statics"
    if (static_dir / filename).exists():
        return send_from_directory(str(static_dir), filename)
    return send_from_directory(str(statics_dir), filename)


@app.route("/api/health", methods=["GET"])
def api_health():
    return jsonify({"success": True, "app": "MAC TENSOR", "version": "2.0.0", "sympy_version": sp.__version__, "numpy_version": np.__version__, "status": "ready"})


@app.route("/api/parse", methods=["POST"])
def api_parse():
    payload = _json_payload()
    expr_str = payload.get("expression") or payload.get("input") or ""
    cfg = load_settings()
    if detect_unit_expression_py(expr_str):
        disp = to_math_display_py(re.sub(r"\[([^\]]+)\]", lambda m: _format_unit_pretty_py(m.group(1)), expr_str.strip()))
        return jsonify({
            "success": True,
            "original_expression": expr_str.strip(),
            "normalized_expression": expr_str.strip(),
            "parsed_expression": disp,
            "display_expression": disp,
            "latex_expression": disp,
            "problem_type": "physical_units",
            "problem_type_label": "Physical Quantity & Units",
            "available_operations": [{"id": "auto", "label": "Evaluate Units", "description": "Compute with dimensional analysis and unit conversion"}],
        })
    normalized = normalize_math_text(expr_str, max_len=int(cfg.get("maxExpressionLength", 2000)))
    struct = parse_problem_structure(normalized, implicit_mult=bool(cfg.get("implicitMultiplication", True)))
    kind = struct["kind"]

    if kind == "matrix":
        mat = struct["matrix"]
        ptype, ops = detect_problem_type(normalized, "matrix")
        parsed_str, latex_str = format_expr(mat), format_latex(mat)
    elif kind == "vector":
        vec = struct["vector"]
        ptype, ops = detect_problem_type(normalized, "vector")
        parsed_str, latex_str = format_expr(list(vec)), format_latex(vec)
    elif kind == "vector_operation":
        ptype, ops = detect_problem_type(normalized, "vector_operation")
        parsed_str, latex_str = normalized, normalized
    elif kind == "system":
        eqs = struct["equations"]
        ptype, ops = detect_problem_type(normalized, "system", equations=eqs)
        parsed_str = " ; ".join(f"{format_expr(l)} = {format_expr(r)}" for l, r in eqs)
        latex_str = r"\begin{cases}" + "\\".join(fr"{format_latex(l)} &= {format_latex(r)}" for l, r in eqs) + r"\end{cases}"
    elif kind == "inequality":
        lhs, rhs, rel_op = struct["lhs"], struct["rhs"], struct["rel_op"]
        ptype, ops = detect_problem_type(normalized, "inequality", lhs=lhs, rhs=rhs, rel_op=rel_op)
        parsed_str, latex_str = f"{format_expr(lhs)} {rel_op} {format_expr(rhs)}", f"{format_latex(lhs)} {rel_op} {format_latex(rhs)}"
    elif kind == "equation":
        lhs, rhs = struct["lhs"], struct["rhs"]
        ptype, ops = detect_problem_type(normalized, "equation", lhs=lhs, rhs=rhs, rel_op="=")
        parsed_str, latex_str = f"{format_expr(lhs)} = {format_expr(rhs)}", f"{format_latex(lhs)} = {format_latex(rhs)}"
    else:
        expr = struct["expr"]
        ptype, ops = detect_problem_type(normalized, "expression", lhs=expr)
        parsed_str, latex_str = format_expr(expr), format_latex(expr)

    return jsonify({
        "success": True,
        "original_expression": expr_str.strip(),
        "normalized_expression": normalized,
        "parsed_expression": parsed_str,
        "display_expression": to_math_display_py(parsed_str),
        "latex_expression": latex_str,
        "problem_type": ptype,
        "problem_type_label": PROBLEM_TYPE_LABELS.get(ptype, ptype.replace("_", " ").title()),
        "available_operations": ops,
    })


@app.route("/api/solve", methods=["POST"])
def api_solve():
    return _solve_with_forced_op("auto", save_history_default=True)


@app.route("/api/simplify", methods=["POST"])
def api_simplify():
    return _solve_with_forced_op("simplify", save_history_default=True)


@app.route("/api/factor", methods=["POST"])
def api_factor():
    return _solve_with_forced_op("factor", save_history_default=True)


@app.route("/api/expand", methods=["POST"])
def api_expand():
    return _solve_with_forced_op("expand", save_history_default=True)


@app.route("/api/solve-equation", methods=["POST"])
def api_solve_equation():
    return _solve_with_forced_op("solve", save_history_default=True)


@app.route("/api/solve-inequality", methods=["POST"])
def api_solve_inequality():
    return _solve_with_forced_op("auto", save_history_default=True)


@app.route("/api/solve-system", methods=["POST"])
def api_solve_system():
    payload = _json_payload()
    if isinstance(payload.get("equations"), list) and not payload.get("expression"):
        payload["expression"] = "; ".join(str(e) for e in payload["equations"])
    return _solve_with_forced_op(payload.get("method") or "auto", save_history_default=True)


@app.route("/api/solve-polynomial", methods=["POST"])
def api_solve_polynomial():
    return _solve_with_forced_op("poly_info", save_history_default=True)


@app.route("/api/solve-fraction", methods=["POST"])
def api_solve_fraction():
    return _solve_with_forced_op("simplify", save_history_default=True)


@app.route("/api/solve-function", methods=["POST"])
def api_solve_function():
    payload = _json_payload()
    return _solve_with_forced_op(payload.get("operation") or "domain_range", save_history_default=True)


@app.route("/api/graph", methods=["POST"])
def api_graph():
    payload = _json_payload()
    expr_str = payload.get("expression") or payload.get("input") or ""
    cfg = load_settings()
    normalized = normalize_math_text(expr_str, max_len=int(cfg.get("maxExpressionLength", 2000)))
    try:
        x_min = float(payload.get("x_min", -10.0))
        x_max = float(payload.get("x_max", 10.0))
        num_points = int(payload.get("num_points", 500))
    except (TypeError, ValueError) as exc:
        raise MathEngineError("Invalid graph range or point count.", code="INVALID_RANGE") from exc
    if not np.isfinite(x_min) or not np.isfinite(x_max) or x_min >= x_max:
        raise MathEngineError("x_min and x_max must be finite, and x_min must be smaller than x_max.", code="INVALID_RANGE")
    num_points = max(50, min(2000, num_points))
    struct = parse_problem_structure(normalized, implicit_mult=bool(cfg.get("implicitMultiplication", True)))

    if struct["kind"] == "equation":
        lhs, rhs = struct["lhs"], struct["rhs"]
        vars_found = extract_variables(lhs - rhs)
        graph = build_graph_payload(lhs, rhs=rhs, rel_op="=", var=vars_found[0] if vars_found else None,
                                    x_min=x_min, x_max=x_max, num_points=num_points, title=f"Graph: {expr_str.strip()}")
    elif struct["kind"] == "inequality":
        lhs, rhs, rel_op = struct["lhs"], struct["rhs"], struct["rel_op"]
        vars_found = extract_variables(lhs - rhs)
        graph = build_graph_payload(lhs, rhs=rhs, rel_op=rel_op, var=vars_found[0] if vars_found else None,
                                    x_min=x_min, x_max=x_max, num_points=num_points, title=f"Graph: {expr_str.strip()}")
    elif struct["kind"] == "expression":
        expr = struct["expr"]
        vars_found = extract_variables(expr)
        graph = build_graph_payload(expr, var=vars_found[0] if vars_found else None,
                                    x_min=x_min, x_max=x_max, num_points=num_points, title=f"Graph: {expr_str.strip()}")
    elif struct["kind"] == "system":
        traces = []
        key_points = []
        for index, (lhs, rhs) in enumerate(struct["equations"], start=1):
            vars_found = extract_variables(lhs - rhs)
            item = build_graph_payload(lhs, rhs=rhs, rel_op="=", var=vars_found[0] if vars_found else None,
                                       x_min=x_min, x_max=x_max, num_points=num_points,
                                       title=f"Equation {index}")
            for trace in item.get("traces", []):
                trace["name"] = f"Equation {index}: {trace.get('name', '')}"
                traces.append(trace)
            key_points.extend(item.get("keyPoints", []))
        graph = {
            "title": f"System graph: {expr_str.strip()}",
            "xRange": [x_min, x_max],
            "traces": traces,
            "keyPoints": key_points,
            "layout": {
                "paper_bgcolor": "#202226", "plot_bgcolor": "#1B1C20",
                "font": {"color": "#E8E9EC", "family": "JetBrains Mono, monospace", "size": 11},
                "xaxis": {"title": "x", "gridcolor": "#303238", "range": [x_min, x_max]},
                "yaxis": {"title": "y", "gridcolor": "#303238"},
            },
        }
    else:
        raise MathEngineError("Graphing is currently available for expressions, equations, inequalities, and systems.", code="GRAPH_UNSUPPORTED")
    if isinstance(graph, dict) and not graph.get("kind"):
        graph["kind"] = "multi2d" if len(graph.get("traces", [])) > 1 else "function2d"
    return jsonify({"success": True, "graph": graph})


@app.route("/api/history", methods=["GET", "POST", "DELETE"])
def api_history():
    if request.method == "GET":
        data = db_list_history(
            search=request.args.get("q", ""),
            favorite_only=request.args.get("favorite", "").lower() in ("1", "true", "yes"),
            folder_name=request.args.get("folder", ""),
            limit=int(request.args.get("limit", 100) or 100),
        )
        return jsonify({"success": True, **data})

    if request.method == "POST":
        payload = _json_payload()
        if payload.get("id") and len(payload) <= 4 and ("favorite" in payload or "folder_name" in payload):
            updated = db_update_history_record(str(payload["id"]), payload)
            if not updated:
                raise MathEngineError("History record not found.", code="NOT_FOUND", status_code=404)
            return jsonify({"success": True, "item": updated})
        return jsonify({"success": True, "item": db_save_history_record(payload)})

    payload = _json_payload()
    rec_id = request.args.get("id") or payload.get("id")
    clear_all = (request.args.get("all", "").lower() in ("1", "true", "yes")) or bool(payload.get("all"))
    return jsonify({"success": True, **db_delete_history(rec_id=rec_id, clear_all=clear_all)})


@app.route("/api/derivative", methods=["POST"])
def api_derivative():
    payload = _json_payload()
    try:
        ord_val = int(payload.get("order", 1))
    except (TypeError, ValueError):
        ord_val = 1
    forced = "derivative2" if ord_val == 2 else ("derivative3" if ord_val == 3 else "derivative")
    return _solve_with_forced_op(forced, save_history_default=True)


@app.route("/api/integral", methods=["POST"])
def api_integral():
    return _solve_with_forced_op("integral", save_history_default=True)


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    if request.method == "GET":
        return jsonify({"success": True, "settings": load_settings()})
    return jsonify({"success": True, "settings": save_settings(_json_payload())})


def run_flask_server(host: str = "127.0.0.1", port: int = 5055) -> None:
    app.run(host=host, port=port, debug=False, use_reloader=False, threaded=True)


def run_desktop_pyside6(port: int = 5055) -> int:
    """Launch MAC TENSOR inside a native PySide6 desktop window when available."""
    try:
        from PySide6.QtCore import QUrl
        from PySide6.QtGui import QColor, QIcon
        from PySide6.QtWebEngineWidgets import QWebEngineView
        from PySide6.QtWidgets import QApplication, QMainWindow
    except ImportError as exc:
        logger.warning("PySide6 / QtWebEngine not installed (%s); falling back to Flask browser mode.", exc)
        run_flask_server("127.0.0.1", port)
        return 0

    server_thread = threading.Thread(target=run_flask_server, args=("127.0.0.1", port), daemon=True)
    server_thread.start()
    time.sleep(0.4)

    qt_app = QApplication(sys.argv)
    qt_app.setApplicationName("MAC TENSOR")
    icon_path = BASE_DIR / "static" / "logo.ico"
    if not icon_path.exists():
        icon_path = BASE_DIR / "statics" / "logo.ico"
    if icon_path.exists():
        qt_app.setWindowIcon(QIcon(str(icon_path)))

    win = QMainWindow()
    win.setWindowTitle("MAC TENSOR — Mathematical Problem Solver")
    win.resize(1380, 880)
    win.setStyleSheet("background-color: #17181B;")

    view = QWebEngineView(win)
    view.page().setBackgroundColor(QColor("#17181B"))
    view.load(QUrl(f"http://127.0.0.1:{port}/"))
    win.setCentralWidget(view)
    win.show()
    return qt_app.exec()


if __name__ == "__main__":
    init_db()
    use_desktop = "--desktop" in sys.argv or os.environ.get("MAC_TENSOR_DESKTOP", "0") == "1"
    port_env = int(os.environ.get("MAC_TENSOR_PORT", "5055"))
    if use_desktop:
        sys.exit(run_desktop_pyside6(port=port_env))
    logger.info("Starting MAC TENSOR server on http://127.0.0.1:%d", port_env)
    run_flask_server(host="127.0.0.1", port=port_env)