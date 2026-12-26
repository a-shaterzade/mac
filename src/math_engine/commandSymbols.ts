/**
 * Single source of truth for mathematical display notation, KaTeX previews,
 * and structured editor template mappings across ALL executable commands.
 *
 * Every surface (Math Keyboard, Commands Library, /cmd Palette, Header Search,
 * Examples, Results, and SOLUTION) reads from this module so engine syntax stays
 * decoupled from textbook mathematical notation.
 */

export interface CommandDisplaySpec {
  /** Short canonical math symbol shown on buttons/chips (null only if plain function name is clearest). */
  symbol: string | null;
  /** Textbook LaTeX preview for Commands Library / Search / Palette cards. */
  latexPreview: string;
  /** Structured TemplateNode key consumed by `createTemplateNode` in src/editor/tree.ts. */
  editorTemplate?: string;
  /** Whether the command has a dedicated iconic mathematical operator/notation. */
  hasMathSymbol: boolean;
}

const SPEC_MAP: Record<string, CommandDisplaySpec> = {
  // ================= Basic Mathematics =================
  sqrt: { symbol: '√x', latexPreview: '\\sqrt{x}', editorTemplate: 'sqrt', hasMathSymbol: true },
  cbrt: { symbol: '∛x', latexPreview: '\\sqrt[3]{x}', editorTemplate: 'cbrt', hasMathSymbol: true },
  nthroot: { symbol: 'ⁿ√x', latexPreview: '\\sqrt[n]{x}', editorTemplate: 'nthroot', hasMathSymbol: true },
  abs: { symbol: '|x|', latexPreview: '\\left|x\\right|', editorTemplate: 'abs', hasMathSymbol: true },
  ln: { symbol: 'ln(x)', latexPreview: '\\ln(x)', editorTemplate: 'ln', hasMathSymbol: true },
  log: { symbol: 'log₁₀(x)', latexPreview: '\\log_{10}(x)', editorTemplate: 'log', hasMathSymbol: true },
  log10: { symbol: 'log₁₀(x)', latexPreview: '\\log_{10}(x)', editorTemplate: 'log', hasMathSymbol: true },
  logbase: { symbol: 'logₐ(x)', latexPreview: '\\log_{a}(x)', editorTemplate: 'logbase', hasMathSymbol: true },
  exp: { symbol: 'eˣ', latexPreview: 'e^{x}', editorTemplate: 'expx', hasMathSymbol: true },
  factorial: { symbol: 'n!', latexPreview: 'n!', editorTemplate: 'factorial', hasMathSymbol: true },
  floor: { symbol: '⌊x⌋', latexPreview: '\\lfloor x \\rfloor', editorTemplate: 'floor', hasMathSymbol: true },
  ceil: { symbol: '⌈x⌉', latexPreview: '\\lceil x \\rceil', editorTemplate: 'ceil', hasMathSymbol: true },

  // ================= Algebra =================
  solve: { symbol: null, latexPreview: '\\operatorname{solve}(f(x)=0)', hasMathSymbol: false },
  factor: { symbol: null, latexPreview: '\\operatorname{factor}(P(x))', hasMathSymbol: false },
  expand: { symbol: null, latexPreview: '\\operatorname{expand}(P(x))', hasMathSymbol: false },
  simplify: { symbol: '≡', latexPreview: '\\operatorname{simplify}(expr)', hasMathSymbol: true },
  partfrac: { symbol: null, latexPreview: '\\operatorname{partfrac}\\left(\\frac{P(x)}{Q(x)}\\right)', hasMathSymbol: false },

  // ================= Trigonometry =================
  sin: { symbol: 'sin', latexPreview: '\\sin(x)', editorTemplate: 'sin', hasMathSymbol: true },
  cos: { symbol: 'cos', latexPreview: '\\cos(x)', editorTemplate: 'cos', hasMathSymbol: true },
  tan: { symbol: 'tan', latexPreview: '\\tan(x)', editorTemplate: 'tan', hasMathSymbol: true },
  asin: { symbol: 'arcsin', latexPreview: '\\arcsin(x)', editorTemplate: 'arcsin', hasMathSymbol: true },
  acos: { symbol: 'arccos', latexPreview: '\\arccos(x)', editorTemplate: 'arccos', hasMathSymbol: true },
  atan: { symbol: 'arctan', latexPreview: '\\arctan(x)', editorTemplate: 'arctan', hasMathSymbol: true },

  // ================= Calculus =================
  diff: { symbol: 'd/dx', latexPreview: '\\frac{d}{dx}f(x)', editorTemplate: 'deriv', hasMathSymbol: true },
  deriv: { symbol: 'd/dx', latexPreview: '\\frac{d}{dx}f(x)', editorTemplate: 'deriv', hasMathSymbol: true },
  nthderiv: { symbol: 'dⁿ/dxⁿ', latexPreview: '\\frac{d^{n}}{dx^{n}}f(x)', editorTemplate: 'nthderiv', hasMathSymbol: true },
  partial: { symbol: '∂/∂x', latexPreview: '\\frac{\\partial}{\\partial x}f(x,y)', editorTemplate: 'partial_deriv', hasMathSymbol: true },
  integrate: { symbol: '∫', latexPreview: '\\int f(x)\\,dx', editorTemplate: 'integral', hasMathSymbol: true },
  defint: { symbol: '∫ₐᵇ', latexPreview: '\\int_{a}^{b} f(x)\\,dx', editorTemplate: 'def_integral', hasMathSymbol: true },
  taylor: { symbol: 'Tₙ(x)', latexPreview: 'T_{n}(x)=\\sum_{k=0}^{n}\\frac{f^{(k)}(a)}{k!}(x-a)^{k}', hasMathSymbol: true },
  tangent: { symbol: null, latexPreview: 'y-f(x_0)=f\'(x_0)(x-x_0)', hasMathSymbol: false },
  normal: { symbol: null, latexPreview: 'y-f(x_0)=-\\frac{1}{f\'(x_0)}(x-x_0)', hasMathSymbol: false },

  // ================= Limits =================
  Limit: { symbol: 'lim', latexPreview: '\\lim_{x \\to a} f(x)', editorTemplate: 'limit', hasMathSymbol: true },
  limit: { symbol: 'lim', latexPreview: '\\lim_{x \\to a} f(x)', editorTemplate: 'limit', hasMathSymbol: true },
  'Limit+': { symbol: 'lim⁺', latexPreview: '\\lim_{x \\to a^{+}} f(x)', editorTemplate: 'limit_right', hasMathSymbol: true },
  'Limit-': { symbol: 'lim⁻', latexPreview: '\\lim_{x \\to a^{-}} f(x)', editorTemplate: 'limit_left', hasMathSymbol: true },

  // ================= Infinite Series =================
  Sum: { symbol: '∑∞', latexPreview: '\\sum_{n=1}^{\\infty} a_{n}', editorTemplate: 'sum_inf', hasMathSymbol: true },
  sum: { symbol: '∑', latexPreview: '\\sum_{n=1}^{N} a_{n}', editorTemplate: 'sum', hasMathSymbol: true },
  SumFinite: { symbol: '∑', latexPreview: '\\sum_{n=a}^{b} a_{n}', editorTemplate: 'sum', hasMathSymbol: true },
  Product: { symbol: '∏∞', latexPreview: '\\prod_{n=1}^{\\infty} a_{n}', editorTemplate: 'prod_inf', hasMathSymbol: true },
  product: { symbol: '∏', latexPreview: '\\prod_{n=1}^{N} a_{n}', editorTemplate: 'product', hasMathSymbol: true },

  // ================= Differential Equations =================
  ode: { symbol: "y′=f(x,y)", latexPreview: '\\frac{dy}{dx}=f(x,y)', hasMathSymbol: true },
  bvp: { symbol: 'y(a),y(b)', latexPreview: 'y\'\'=f(x,y,y\')', hasMathSymbol: true },

  // ================= Numerical Methods =================
  bisection: { symbol: '[a,b]', latexPreview: 'f(a)\\cdot f(b)<0', hasMathSymbol: true },
  newton: { symbol: 'xₙ₊₁', latexPreview: 'x_{n+1}=x_n-\\frac{f(x_n)}{f\'(x_n)}', hasMathSymbol: true },
  secant: { symbol: 'sec', latexPreview: 'x_{n+1}=x_n-f(x_n)\\frac{x_n-x_{n-1}}{f(x_n)-f(x_{n-1})}', hasMathSymbol: false },

  // ================= Advanced Calculus =================
  dblint: { symbol: '∬', latexPreview: '\\iint_{R} f(x,y)\\,dx\\,dy', editorTemplate: 'dblint', hasMathSymbol: true },
  tplint: { symbol: '∭', latexPreview: '\\iiint_{V} f(x,y,z)\\,dx\\,dy\\,dz', editorTemplate: 'tplint', hasMathSymbol: true },
  lineint: { symbol: '∮', latexPreview: '\\oint_{C} f\\,ds', editorTemplate: 'lineint', hasMathSymbol: true },
  surfint: { symbol: '∬ₛ', latexPreview: '\\iint_{S} f\\,dS', editorTemplate: 'surfint', hasMathSymbol: true },
  arclength: { symbol: 'L=∫ds', latexPreview: 'L=\\int_{a}^{b}\\sqrt{1+(f\'(x))^2}\\,dx', hasMathSymbol: true },
  revvolume: { symbol: 'V=π∫y²', latexPreview: 'V=\\pi\\int_{a}^{b}[f(x)]^2\\,dx', hasMathSymbol: true },
  revsurface: { symbol: 'S=2π∫yds', latexPreview: 'S=2\\pi\\int_{a}^{b}|f(x)|\\sqrt{1+(f\'(x))^2}\\,dx', hasMathSymbol: true },
  minimize: { symbol: 'min f', latexPreview: '\\min_{x\\in[a,b]} f(x)', hasMathSymbol: true },
  maximize: { symbol: 'max f', latexPreview: '\\max_{x\\in[a,b]} f(x)', hasMathSymbol: true },
  analyze: { symbol: 'f, f′, f″', latexPreview: 'f(x),\\,f\'(x),\\,f\'\'(x)', hasMathSymbol: true },
  domain: { symbol: 'Dom(f)', latexPreview: '\\operatorname{Dom}(f)', hasMathSymbol: true },
  range: { symbol: 'Ran(f)', latexPreview: '\\operatorname{Ran}(f)', hasMathSymbol: true },
  asymptotes: { symbol: 'x→∞', latexPreview: '\\lim_{x\\to\\pm\\infty} f(x)', hasMathSymbol: true },
  continuity: { symbol: 'lim=f(a)', latexPreview: '\\lim_{x\\to a} f(x)=f(a)', hasMathSymbol: true },
  extrema: { symbol: 'max/min', latexPreview: 'f\'(x)=0', hasMathSymbol: true },
  inflection: { symbol: 'f″=0', latexPreview: 'f\'\'(x)=0', hasMathSymbol: true },
  intersect: { symbol: 'f=g', latexPreview: 'f(x)=g(x)', hasMathSymbol: true },

  // ================= Linear Algebra =================
  Matrix: { symbol: '[A]', latexPreview: '\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}', editorTemplate: 'mat2', hasMathSymbol: true },
  linsolve: { symbol: 'Ax=b', latexPreview: 'A\\mathbf{x}=\\mathbf{b}', hasMathSymbol: true },
  vec: { symbol: '⟨v⟩', latexPreview: '\\langle x,y \\rangle', editorTemplate: 'vec2', hasMathSymbol: true },
  det: { symbol: 'det(A)', latexPreview: '\\det(A)', hasMathSymbol: true },
  inv: { symbol: 'A⁻¹', latexPreview: 'A^{-1}', hasMathSymbol: true },
  transpose: { symbol: 'Aᵀ', latexPreview: 'A^{\\mathsf{T}}', hasMathSymbol: true },
  rank: { symbol: 'rank', latexPreview: '\\operatorname{rank}(A)', hasMathSymbol: false },
  trace: { symbol: 'tr(A)', latexPreview: '\\operatorname{tr}(A)', hasMathSymbol: true },
  eigenvals: { symbol: 'λ', latexPreview: '\\det(A-\\lambda I)=0', hasMathSymbol: true },
  eigenvecs: { symbol: 'vλ', latexPreview: 'A\\mathbf{v}=\\lambda\\mathbf{v}', hasMathSymbol: true },
  cross: { symbol: 'u×v', latexPreview: '\\mathbf{u}\\times\\mathbf{v}', hasMathSymbol: true },
  dot: { symbol: 'u·v', latexPreview: '\\mathbf{u}\\cdot\\mathbf{v}', hasMathSymbol: true },
  norm: { symbol: '‖v‖', latexPreview: '\\|\\mathbf{v}\\|', hasMathSymbol: true },
  rref: { symbol: 'RREF', latexPreview: '\\operatorname{RREF}(A)', hasMathSymbol: false },
  lu: { symbol: 'LU', latexPreview: 'A=LU', hasMathSymbol: false },
  qr: { symbol: 'QR', latexPreview: 'A=QR', hasMathSymbol: false },
  cholesky: { symbol: 'LLᵀ', latexPreview: 'A=LL^{\\mathsf{T}}', hasMathSymbol: true },
  svd: { symbol: 'UΣVᵀ', latexPreview: 'A=U\\Sigma V^{\\mathsf{T}}', hasMathSymbol: true },

  // ================= Vector Calculus =================
  grad: { symbol: '∇f', latexPreview: '\\nabla f', editorTemplate: 'grad', hasMathSymbol: true },
  divergence: { symbol: '∇·F', latexPreview: '\\nabla \\cdot \\mathbf{F}', editorTemplate: 'divergence', hasMathSymbol: true },
  curl: { symbol: '∇×F', latexPreview: '\\nabla \\times \\mathbf{F}', editorTemplate: 'curl', hasMathSymbol: true },
  laplacian: { symbol: '∇²f', latexPreview: '\\nabla^{2} f', editorTemplate: 'laplacian', hasMathSymbol: true },
  jacobian: { symbol: 'J(f)', latexPreview: 'J(\\mathbf{f})=\\left[\\frac{\\partial f_i}{\\partial x_j}\\right]', hasMathSymbol: true },
  hessian: { symbol: 'H(f)', latexPreview: 'H(f)=\\left[\\frac{\\partial^2 f}{\\partial x_i \\partial x_j}\\right]', hasMathSymbol: true },

  // ================= Statistics & Probability =================
  mean: { symbol: 'x̄', latexPreview: '\\bar{x}', hasMathSymbol: true },
  median: { symbol: 'x̃', latexPreview: '\\tilde{x}', hasMathSymbol: true },
  var: { symbol: 's²', latexPreview: 's^{2}', hasMathSymbol: true },
  std: { symbol: 'σ', latexPreview: '\\sigma', hasMathSymbol: true },
  cov: { symbol: 'Cov', latexPreview: '\\operatorname{Cov}(X,Y)', hasMathSymbol: false },
  covmat: { symbol: 'Σ', latexPreview: '\\Sigma_{ij}=\\operatorname{Cov}(X_i,X_j)', hasMathSymbol: true },
  corr: { symbol: 'ρ', latexPreview: '\\rho(X,Y)', hasMathSymbol: true },
  corrmat: { symbol: 'R', latexPreview: 'R_{ij}=\\rho(X_i,X_j)', hasMathSymbol: false },
  normalpdf: { symbol: 'φ(z)', latexPreview: '\\varphi(x;\\mu,\\sigma)', hasMathSymbol: true },
  normalcdf: { symbol: 'Φ(z)', latexPreview: '\\Phi(x;\\mu,\\sigma)', hasMathSymbol: true },
  normalinv: { symbol: 'Φ⁻¹(p)', latexPreview: '\\Phi^{-1}(p;\\mu,\\sigma)', hasMathSymbol: true },
  binompmf: { symbol: 'B(n,p)', latexPreview: 'P(X=k)=\\binom{n}{k}p^k(1-p)^{n-k}', hasMathSymbol: true },
  binomcdf: { symbol: '∑B(n,p)', latexPreview: 'P(X\\le k)=\\sum_{i=0}^{k}\\binom{n}{i}p^i(1-p)^{n-i}', hasMathSymbol: true },
  poissonpmf: { symbol: 'Pois(λ)', latexPreview: 'P(X=k)=\\frac{\\lambda^k e^{-\\lambda}}{k!}', hasMathSymbol: true },
  poissoncdf: { symbol: '∑Pois', latexPreview: 'P(X\\le k)=\\sum_{i=0}^{k}\\frac{\\lambda^i e^{-\\lambda}}{i!}', hasMathSymbol: true },
  exppdf: { symbol: 'λe⁻ˣ', latexPreview: 'f(x)=\\lambda e^{-\\lambda x}', hasMathSymbol: true },
  expcdf: { symbol: '1−e⁻ˣ', latexPreview: 'F(x)=1-e^{-\\lambda x}', hasMathSymbol: true },
  uniformpdf: { symbol: 'U(a,b)', latexPreview: 'f(x)=\\frac{1}{b-a}', hasMathSymbol: true },
  uniformcdf: { symbol: 'Fᵤ(x)', latexPreview: 'F(x)=\\frac{x-a}{b-a}', hasMathSymbol: true },
  ttest: { symbol: 't-test', latexPreview: 't=\\frac{\\bar{x}-\\mu_0}{s/\\sqrt{n}}', hasMathSymbol: true },
  chisqtest: { symbol: 'χ²', latexPreview: '\\chi^2=\\sum\\frac{(O_i-E_i)^2}{E_i}', hasMathSymbol: true },
  anova: { symbol: 'F-test', latexPreview: 'F=\\frac{MS_{\\text{between}}}{MS_{\\text{within}}}', hasMathSymbol: true },
  ci: { symbol: 'CI', latexPreview: '\\bar{x}\\pm t^*\\frac{s}{\\sqrt{n}}', hasMathSymbol: false },
  linreg: { symbol: 'ŷ=ax+b', latexPreview: '\\hat{y}=ax+b', hasMathSymbol: true },
  polyreg: { symbol: 'ŷ=∑aᵢxⁱ', latexPreview: '\\hat{y}=\\sum_{i=0}^{d} a_i x^i', hasMathSymbol: true },
  mvreg: { symbol: 'ŷ=Xβ', latexPreview: '\\hat{\\mathbf{y}}=X\\boldsymbol{\\beta}', hasMathSymbol: true },
  residuals: { symbol: 'eᵢ', latexPreview: 'e_i=y_i-\\hat{y}_i', hasMathSymbol: true },

  // ================= Geometry =================
  distance: { symbol: 'd(A,B)', latexPreview: 'd=\\sqrt{(x_2-x_1)^2+(y_2-y_1)^2}', hasMathSymbol: true },
  parametric: { symbol: 'r(t)', latexPreview: '(x(t),\\,y(t))', hasMathSymbol: true },
  polar: { symbol: 'r(θ)', latexPreview: 'r=f(\\theta)', hasMathSymbol: true },

  // ================= Number Theory =================
  isprime: { symbol: 'p?', latexPreview: 'n\\in\\mathbb{P}?', hasMathSymbol: true },
  primes: { symbol: '{p}', latexPreview: '\\{p\\in\\mathbb{P}:p\\le n\\}', hasMathSymbol: true },
  nthprime: { symbol: 'pₙ', latexPreview: 'p_n', hasMathSymbol: true },
  primecount: { symbol: 'π(n)', latexPreview: '\\pi(n)', hasMathSymbol: true },
  primefactor: { symbol: '∏pᵢᵉⁱ', latexPreview: 'n=\\prod p_i^{e_i}', hasMathSymbol: true },
  gcd: { symbol: 'gcd', latexPreview: '\\gcd(a,b)', hasMathSymbol: false },
  lcm: { symbol: 'lcm', latexPreview: '\\operatorname{lcm}(a,b)', hasMathSymbol: false },
  mod: { symbol: 'a mod b', latexPreview: 'a \\bmod b', hasMathSymbol: true },
  modinverse: { symbol: 'a⁻¹', latexPreview: 'a^{-1}\\pmod{m}', hasMathSymbol: true },
  modpow: { symbol: 'aᵇ mod m', latexPreview: 'a^b \\bmod m', hasMathSymbol: true },
  modgcd: { symbol: 'ax+by=g', latexPreview: 'ax+by=\\gcd(a,b)', hasMathSymbol: true },
  diophantine: { symbol: 'ax+by=c', latexPreview: 'ax+by=c', hasMathSymbol: true },
  totient: { symbol: 'φ(n)', latexPreview: '\\varphi(n)', hasMathSymbol: true },
  divisors: { symbol: 'd | n', latexPreview: '\\{d\\in\\mathbb{Z}^+:d\\mid n\\}', hasMathSymbol: true },
  numdivisors: { symbol: 'τ(n)', latexPreview: '\\tau(n)', hasMathSymbol: true },
  divsum: { symbol: 'σ(n)', latexPreview: '\\sigma(n)', hasMathSymbol: true },
  mobius: { symbol: 'μ(n)', latexPreview: '\\mu(n)', hasMathSymbol: true },
  crt: { symbol: 'x≡aᵢ', latexPreview: 'x\\equiv a_i\\pmod{m_i}', hasMathSymbol: true },

  // ================= Discrete Mathematics =================
  truthTable: { symbol: '¬∧∨→', latexPreview: 'P\\land Q,\\,P\\lor Q,\\,P\\to Q', hasMathSymbol: true },
  tautology: { symbol: '⊨P', latexPreview: '\\models P', hasMathSymbol: true },
  contradiction: { symbol: '⊥', latexPreview: 'P\\equiv\\bot', hasMathSymbol: true },
  equivalent: { symbol: '⇔', latexPreview: 'P\\iff Q', hasMathSymbol: true },
  implies: { symbol: '⇒', latexPreview: 'P\\implies Q', hasMathSymbol: true },
  binom: { symbol: 'C(n,r)', latexPreview: '\\binom{n}{r}', editorTemplate: 'binom', hasMathSymbol: true },
  comb: { symbol: 'C(n,r)', latexPreview: '\\binom{n}{r}', editorTemplate: 'binom', hasMathSymbol: true },
  perm: { symbol: 'P(n,r)', latexPreview: 'P(n,r)=\\frac{n!}{(n-r)!}', hasMathSymbol: true },
  multinomial: { symbol: 'n!/∏kᵢ!', latexPreview: '\\binom{n}{k_1,\\dots,k_m}', hasMathSymbol: true },
  sequence: { symbol: '{aₙ}', latexPreview: '\\{a_n\\}_{n=1}^{N}', hasMathSymbol: true },
  recurrence: { symbol: 'aₙ=∑cᵢaₙ₋ᵢ', latexPreview: 'a_n=\\sum c_i a_{n-i}', hasMathSymbol: true },
  union: { symbol: 'A∪B', latexPreview: 'A\\cup B', hasMathSymbol: true },
  intersection: { symbol: 'A∩B', latexPreview: 'A\\cap B', hasMathSymbol: true },
  setdiff: { symbol: 'A∖B', latexPreview: 'A\\setminus B', hasMathSymbol: true },
  powerset: { symbol: '𝒫(A)', latexPreview: '\\mathcal{P}(A)', hasMathSymbol: true },
  cartesian: { symbol: 'A×B', latexPreview: 'A\\times B', hasMathSymbol: true },

  // ================= Graph Theory =================
  graph: { symbol: 'G=(V,E)', latexPreview: 'G=(V,E)', hasMathSymbol: true },
  adjacency: { symbol: 'A(G)', latexPreview: 'A(G)', hasMathSymbol: true },
  bfs: { symbol: 'BFS', latexPreview: '\\operatorname{BFS}(G,s)', hasMathSymbol: false },
  dfs: { symbol: 'DFS', latexPreview: '\\operatorname{DFS}(G,s)', hasMathSymbol: false },
  dijkstra: { symbol: 'd*(u,v)', latexPreview: 'd^*(u,v)', hasMathSymbol: true },
  bellmanford: { symbol: 'd*(u,v)', latexPreview: 'd^*(u,v)', hasMathSymbol: true },
  kruskal: { symbol: 'MST', latexPreview: '\\operatorname{MST}(G)', hasMathSymbol: false },
  prim: { symbol: 'MST', latexPreview: '\\operatorname{MST}(G)', hasMathSymbol: false },
  toposort: { symbol: 'DAG', latexPreview: '\\operatorname{TopoSort}(G)', hasMathSymbol: false },
  connected: { symbol: 'G₀', latexPreview: 'G_0', hasMathSymbol: true },
  hascycle: { symbol: '↺', latexPreview: '\\text{Cycle}(G)', hasMathSymbol: true },
  bipartite: { symbol: 'Kₘ,ₙ', latexPreview: 'K_{m,n}', hasMathSymbol: true },
  degrees: { symbol: 'deg(v)', latexPreview: '\\deg(v)', hasMathSymbol: true },

  // ================= Engineering Mathematics / Transforms =================
  Laplace: { symbol: 'ℒ{f}', latexPreview: '\\mathcal{L}\\left\\{f(t)\\right\\}', editorTemplate: 'laplace', hasMathSymbol: true },
  InverseLaplace: { symbol: 'ℒ⁻¹{F}', latexPreview: '\\mathcal{L}^{-1}\\left\\{F(s)\\right\\}', editorTemplate: 'invlaplace', hasMathSymbol: true },
  Fourier: { symbol: 'ℱ{f}', latexPreview: '\\mathcal{F}\\left\\{f(t)\\right\\}', editorTemplate: 'fourier', hasMathSymbol: true },
  InverseFourier: { symbol: 'ℱ⁻¹{F}', latexPreview: '\\mathcal{F}^{-1}\\left\\{F(\\omega)\\right\\}', editorTemplate: 'invfourier', hasMathSymbol: true },
};

const LOWER_SPEC_MAP: Record<string, CommandDisplaySpec> = Object.fromEntries(
  Object.entries(SPEC_MAP).map(([k, v]) => [k.toLowerCase(), v])
);

export function getCommandDisplaySpec(command: string): CommandDisplaySpec {
  const found = SPEC_MAP[command] ?? LOWER_SPEC_MAP[command.toLowerCase()];
  if (found) return found;
  const safe = command.replace(/[^A-Za-z0-9_]/g, '');
  return {
    symbol: null,
    latexPreview: `\\operatorname{${safe || command}}(\\cdot)`,
    hasMathSymbol: false,
  };
}

export function getCommandMathSymbol(command: string): string | null {
  return getCommandDisplaySpec(command).symbol;
}

export function getCommandLatexPreview(command: string): string {
  return getCommandDisplaySpec(command).latexPreview;
}

export function getCommandEditorTemplate(command: string): string | undefined {
  return getCommandDisplaySpec(command).editorTemplate;
}

/**
 * Formats a command label showing its canonical math symbol when one exists,
 * while preserving the function name cleanly for discoverability.
 */
export function formatCommandLabel(command: string): { symbol: string | null; call: string } {
  return {
    symbol: getCommandMathSymbol(command),
    call: `${command}()`,
  };
}
