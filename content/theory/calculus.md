---
course: calculus
title: "Теория: математический анализ"
---

# Соглашения курса

- $\N = \{1, 2, 3, \dots\}$: последовательности начинаются с $a_1$, индукция — с $P(1)$. В дискретной математике $0 \in \N$.
- $C_n^k$ — число сочетаний из $n$ по $k$ ($n$ снизу); в англоязычной литературе $\binom{n}{k}$.
- «Возрастающая» — строго: $a_n < a_{n+1}$; нестрогая — «неубывающая».
- Бесконечно большая: $|a_n| \to +\infty$, знак не важен; $(-1)^n n \to \infty$, но не к $+\infty$ и не к $-\infty$.
- Монотонность и непрерывность $a^x$ приняты без доказательства; непрерывность $\ln x$ и $x^\alpha$ из них выводится.
- $\operatorname{tg}$, $\operatorname{ctg}$, $\operatorname{arctg}$ — русская запись $\tan$, $\cot$, $\arctan$.
- $o(g)$, $O(g)$ и $\sim$ — только для $g$, не обращающихся в ноль около точки.
- Устранимый разрыв не считается разрывом первого рода: первый род — только скачок.
- Производная — только конечный предел; «бесконечная производная» производной не считается.

# 1. Логика и индукция

::: {.definition ref="def:lec01:statement"}
**Высказывание** — утверждение, про которое можно сказать, истинно оно или ложно.
:::

::: {.definition ref="def:lec01:predicate"}
**Предикат** — утверждение, зависящее от переменных, которое становится высказыванием при любых значениях переменных.
:::

::: {.definition ref="def:lec01:quantifiers"}
**Кванторы.**

- $\forall x \in X\ P(x)$ истинно, если $P(x)$ истинно при каждом $x \in X$;
- $\exists x \in X\ P(x)$ истинно, если $P(x)$ истинно хотя бы при одном $x \in X$.
:::

::: {.proposition ref="prop:lec01:order"}
1. Соседние одноименные кванторы с независимыми областями перестановочны.
2. $\exists y\, \forall x\ P \Rightarrow \forall x\, \exists y\ P$.
3. Обратное неверно.

*Идея:* одно $y_0$ из левой части годится для всех $x$; контрпример к обратному — предикат $y \ge x^2$: $\forall x\, \exists y$ истинно, $\exists y\, \forall x$ ложно.
:::

::: {.definition ref="def:lec01:operations"}
**Логические операции.**

- $A \wedge B$ истинна, когда истинны обе;
- $A \vee B$ — когда истинна хотя бы одна;
- $\lnot A$ — когда $A$ ложно;
- $A \Rightarrow B$ ложна только при истинной $A$ и ложной $B$;
- $A \Leftrightarrow B$ — это $(A \Rightarrow B) \wedge (B \Rightarrow A)$.
:::

::: {.definition ref="def:lec01:tautology"}
**Тавтология** — формула, истинная при всех наборах значений входящих в неё высказываний.

**Равносильные** формулы — их значения совпадают при каждом наборе.
:::

::: {.proposition ref="prop:lec01:laws"}
Равносильны:

1. $\lnot\lnot A$ и $A$;
2. $\lnot(A \wedge B)$ и $\lnot A \vee \lnot B$; $\lnot(A \vee B)$ и $\lnot A \wedge \lnot B$;
3. $A \Rightarrow B$ и $\lnot A \vee B$;
4. $\lnot(A \Rightarrow B)$ и $A \wedge \lnot B$;
5. $A \Rightarrow B$ и $\lnot B \Rightarrow \lnot A$.

*Идея:* таблицы истинности.
:::

::: {.theorem ref="thm:lec01:negation"}
- $\lnot \forall x \in X\ P(x) \Leftrightarrow \exists x \in X\ \lnot P(x)$;
- $\lnot \exists x \in X\ P(x) \Leftrightarrow \forall x \in X\ \lnot P(x)$.

Для цепочки кванторов $\lnot$ проносится слева направо, ограничения $x \in X$ сохраняются.

*Идея:* $\forall$-высказывание ложно ровно тогда, когда есть контрпример.
:::

::: {.axiom ref="ax:lec01:induction"}
Если $P(1)$ и $\forall k \in \N\ (P(k) \Rightarrow P(k+1))$, то $\forall n \in \N\ P(n)$.
:::

::: {.proposition ref="prop:lec01:sum"}
$1 + 2 + \dots + n = \frac{n(n+1)}{2}$.

*Идея:* индукция, $\frac{k(k+1)}{2} + (k + 1) = \frac{(k+1)(k+2)}{2}$.
:::

::: {.proposition ref="prop:lec01:induction-n0"}
Если $P(n_0)$ и $\forall k \ge n_0\ (P(k) \Rightarrow P(k+1))$, то $P(n)$ при всех $n \ge n_0$.

*Идея:* обычная индукция для $Q(m) = P(m + n_0 - 1)$.
:::

::: {.proposition ref="prop:lec01:induction-two"}
Если $P(1)$, $P(2)$ и $\forall k\ (P(k) \wedge P(k+1) \Rightarrow P(k+2))$, то $\forall n\ P(n)$.

*Идея:* обычная индукция для $Q(n) = P(n) \wedge P(n+1)$.
:::

::: {.theorem ref="thm:lec01:bernoulli"}
$\forall n \in \N\ \forall x \ge -1\colon (1 + x)^n \ge 1 + nx$.

*Идея:* индукция по $n$; в переходе домножаем на $1 + x \ge 0$ и отбрасываем $kx^2 \ge 0$.
:::

# 2. Комбинаторика и последовательности

::: {.definition ref="def:lec02:permutation"}
**Перестановка** $n$-элементного множества — упорядоченный набор всех его элементов; их число $P_n$.
:::

::: {.proposition ref="prop:lec02:permutations"}
$P_n = n!$.

*Идея:* правило произведения: $n$ вариантов на первое место, $n - 1$ на второе, …
:::

::: {.definition ref="def:lec02:arrangement"}
**Размещение** из $n$ по $k$ ($0 \le k \le n$) — упорядоченный набор $k$ различных элементов $n$-элементного множества; их число $A_n^k$.
:::

::: {.proposition ref="prop:lec02:arrangements"}
$A_n^k = n(n-1)\cdots(n-k+1) = \frac{n!}{(n-k)!}$; $0! = 1$.

*Идея:* правило произведения для $k$ мест.
:::

::: {.definition ref="def:lec02:combination"}
**Сочетание** из $n$ по $k$ ($0 \le k \le n$) — $k$-элементное подмножество $n$-элементного множества; их число $C_n^k$.
:::

::: {.proposition ref="prop:lec02:combinations"}
$C_n^k = \frac{A_n^k}{k!} = \frac{n!}{k!(n-k)!}$.

*Идея:* каждое сочетание соответствует ровно $k!$ размещениям.
:::

::: {.proposition ref="prop:lec02:pascal"}
1. $C_n^k = C_n^{n-k}$.
2. $C_n^k = C_{n-1}^k + C_{n-1}^{k-1}$ при $1 \le k \le n - 1$.

*Идея:*

1. Подмножество $\leftrightarrow$ дополнение.
2. Разбиение подмножеств по тому, содержат ли они фиксированный элемент.
:::

::: {.proposition ref="prop:lec02:repetitions"}
1. $\overline{A}_n^k = n^k$;
2. $P(n; m_1, \dots, m_s) = \frac{n!}{m_1! \cdots m_s!}$;
3. $\overline{C}_n^k = C_{n+k-1}^k$.

*Идея:*

1. Правило произведения.
2. Деление на перестановки одинаковых букв.
3. Кодирование звездочками и перегородками.
:::

::: {.theorem ref="thm:lec02:binomial"}
$(a + b)^n = \sum_{k=0}^{n} C_n^k a^k b^{n-k}$ (здесь $0^0 = 1$).

*Идея:* при раскрытии $n$ скобок одночлен $a^k b^{n-k}$ получается столько раз, сколькими способами можно выбрать $k$ скобок, из которых берется $a$.
:::

::: {.corollary ref="cor:lec02:sum"}
$\sum_{k=0}^{n} C_n^k = 2^n$, $\sum_{k=0}^{n} (-1)^k C_n^k = 0$.

*Идея:* $a = b = 1$ и $a = -1$, $b = 1$ в формуле бинома.
:::

::: {.theorem ref="thm:lec02:multinomial"}
$$(x_1 + \dots + x_s)^n = \sum_{m_1 + \dots + m_s = n} P(n; m_1, \dots, m_s) x_1^{m_1} \cdots x_s^{m_s}.$$

*Идея:* как у бинома — число слов из $m_1$ букв $x_1$, …, $m_s$ букв $x_s$.
:::

::: {.definition ref="def:lec02:sequence"}
**Последовательность** $(a_n)_{n \in \N}$ — набор вещественных чисел, пронумерованных натуральными индексами (функция $\N \to \R$).
:::

::: {.definition ref="def:lec02:monotone"}
**Монотонная последовательность** — любого из четырех типов (при всех $n \in \N$):

- возрастающая $a_n < a_{n+1}$;
- убывающая $a_n > a_{n+1}$;
- неубывающая $a_n \le a_{n+1}$;
- невозрастающая $a_n \ge a_{n+1}$.
:::

::: {.definition ref="def:lec02:bounded-above"}
**Ограниченная сверху** последовательность: $\exists C \in \R\ \forall n \in \N\colon a_n < C$.

- **Снизу**: $\exists C \in \R\ \forall n\colon a_n > C$.
- **Ограниченная** — и сверху, и снизу.
:::

::: {.proposition ref="prop:lec02:bounded-abs"}
$(a_n)$ ограничена $\Leftrightarrow \exists C > 0\ \forall n\colon |a_n| < C$.

*Идея:* «$\Leftarrow$»: $-C < a_n < C$; «$\Rightarrow$»: $C = |C_1| + |C_2|$.
:::

# 3. Предел последовательности

::: {.definition ref="def:lec03:neighborhood"}
**$\varepsilon$-окрестность** точки $a$: $U_\varepsilon(a) = (a - \varepsilon, a + \varepsilon)$, $\varepsilon > 0$.
:::

::: {.definition ref="def:lec03:limit"}
**Предел последовательности:** $\lim\limits_{n \to \infty} a_n = a \in \R$, если
$$\forall \varepsilon > 0\ \exists N = N(\varepsilon) \in \N\ \forall n > N\colon |a_n - a| < \varepsilon.$$
:::

::: {.definition ref="def:lec03:convergent"}
**Сходящаяся последовательность** — та, у которой есть конечный предел.

**Расходящаяся** — та, у которой его нет:
$$\forall a\ \exists \varepsilon > 0\ \forall N\ \exists n > N\colon |a_n - a| \ge \varepsilon.$$
:::

::: {.proposition ref="prop:lec03:finitely-many" status="доказательство — на семинаре"}
$a_n \to a \Leftrightarrow$ для любого $\varepsilon > 0$ вне $U_\varepsilon(a)$ лишь конечное число членов (номеров).

*Идея:* номера вне окрестности не больше $N(\varepsilon)$; обратно, $N$ — наибольший из них (если таких номеров нет, как у постоянной последовательности, годится $N = 1$).
:::

::: {.proposition ref="prop:lec03:finite-change" status="доказательство — на семинаре"}
Изменение конечного числа членов и сдвиг номера $b_n = a_{n \pm p}$ не меняют сходимости и предела. При сдвиге назад задай $b_1, \dots, b_p$ произвольно.

*Идея:* $N_b = \max(N_a, n_0)$ или $\max(N_a + p, n_0)$.
:::

::: {.theorem ref="thm:lec03:uniqueness"}
Если $a_n \to a$ и $a_n \to b$, то $a = b$.

*Идея:* от противного; окрестности радиуса $\frac{|b - a|}{3}$ не пересекаются, а член с номером $n > \max(N_1, N_2)$ лежит в обеих.
:::

::: {.theorem ref="thm:lec03:bounded"}
Сходящаяся последовательность ограничена.

*Идея:* $\varepsilon = 2$; $m = \min(a_1, \dots, a_N, a - 2)$, $M = \max(a_1, \dots, a_N, a + 2)$, $m \le a_n \le M$.
:::

::: {.corollary ref="cor:lec03:unbounded"}
Неограниченная последовательность расходится. Обратное неверно: $(-1)^n$ ограничена и расходится.
:::

::: {.proposition ref="prop:lec03:triangle"}
$|x + y| \le |x| + |y|$; равносильная форма $|u - v| \le |u - w| + |w - v|$.
:::

::: {.theorem ref="thm:lec03:sum"}
Если $a_n \to a$, $b_n \to b$, то:

1. $a_n \pm b_n \to a \pm b$;
2. $a_n b_n \to ab$;
3. $\frac{a_n}{b_n} \to \frac ab$ при $b_n \ne 0$, $b \ne 0$.

*Идея* (1): $|(a_n + b_n) - (a + b)| \le |a_n - a| + |b_n - b|$, номера для $\frac\varepsilon2$, $N = \max(N_1, N_2)$.
:::

# 4. Бесконечно малые и арифметика предела

::: {.definition ref="def:lec04:infinite-limit"}
**Бесконечный предел:**

- $\lim a_n = \infty$, если $\forall M > 0\ \exists N = N(M)\ \forall n > N\colon |a_n| > M$;
- $\lim a_n = +\infty$ — то же с $a_n > M$;
- $\lim a_n = -\infty$ — с $a_n < -M$.
:::

::: {.definition ref="def:lec04:small-large"}
**Бесконечно малая** (б.м.): $a_n \to 0$; **бесконечно большая** (б.б.): $a_n \to \infty$ (без знака).
:::

::: {.proposition ref="prop:lec04:reciprocal"}
1. $\frac{1}{\text{б.б.}}$ — б.м. (вместо обратных к нулевым членам возьми любые числа).
2. $\frac{1}{\text{б.м.}}$ — б.б. (при $a_n \ne 0$).

*Идея:* $\left|\frac{1}{a_n}\right| < \varepsilon \Leftrightarrow |a_n| > \frac1\varepsilon$; номер $N\left(\frac1\varepsilon\right)$.
:::

::: {.proposition ref="prop:lec04:bounded-small"}
Ограниченная, умноженная на б.м., — б.м.

*Идея:* $|a_n b_n| \le C|b_n|$, номер $N\left(\frac\varepsilon C\right)$.
:::

::: {.corollary ref="cor:lec04:small-algebra"}
- Сумма, разность, произведение б.м. и произведение б.м. на число — б.м.
- Б.м. ограничена.
:::

::: {.lemma ref="lem:lec04:decomposition"}
$a_n \to a \Leftrightarrow a_n = a + \alpha_n$, где $\alpha_n$ — б.м.
:::

::: {.theorem ref="thm:lec04:product"}
Если $a_n \to a$, $b_n \to b$, то $a_n b_n \to ab$.

*Идея:* $a_n b_n - ab = a\beta_n + b\alpha_n + \alpha_n\beta_n$ — сумма б.м.
:::

::: {.definition ref="def:lec04:separated"}
**Отделимая от нуля** последовательность: $\exists \delta > 0\ \forall n \in \N\colon |d_n| > \delta$.
:::

::: {.proposition ref="prop:lec04:separated"}
Если $a_n \to a \ne 0$ и $a_n \ne 0$ при всех $n$, то $(a_n)$ отделима от нуля.

*Идея:* $\varepsilon_0 = \frac{|a|}{2}$, $\delta = \frac12\min\left(|a_1|, \dots, |a_N|, \frac{|a|}{2}\right)$.
:::

::: {.proposition ref="prop:lec04:reciprocal-bounded"}
1. $\frac{1}{\text{отделимая}}$ — ограниченная ($C = \frac1\delta$).
2. $\frac{1}{\text{ограниченная}}$ — отделимая (при $c_n \ne 0$, $\delta = \frac1C$).
:::

::: {.theorem ref="thm:lec04:quotient"}
Если $a_n \to a$, $b_n \to b \ne 0$, $b_n \ne 0$, то $\frac{a_n}{b_n} \to \frac ab$.

*Идея:* $\frac{a_n}{b_n} - \frac ab = \frac1b \cdot \frac{1}{b_n} \cdot (b\alpha_n - a\beta_n)$ — ограниченная · б.м.; $\frac{1}{b_n}$ ограничена, так как $b_n$ отделима от нуля.
:::

::: {.theorem ref="thm:lec04:inequality"}
Если $a_n \to a$, $b_n \to b$ и $a_n \ge b_n$ при $n > N$, то $a \ge b$. Из строгого неравенства следует только нестрогое ($\frac1n > 0$).

*Идея:* от противного, $\varepsilon_0 = \frac{b - a}{3}$, непересекающиеся окрестности дают $a_n < b_n$.
:::

::: {.corollary ref="cor:lec04:bound-limit"}
Если $a_n \to a$ и $a_n \le C$ (соответственно $\ge C$) с некоторого номера, то $a \le C$ (соответственно $a \ge C$).
:::

::: {.theorem ref="thm:lec04:squeeze"}
Если $a_n \le b_n \le c_n$ при $n > N$ и $a_n \to a$, $c_n \to a$, то $b_n \to a$.

*Идея:* $a - \varepsilon < a_n \le b_n \le c_n < a + \varepsilon$ при $n > \max(N, N_1, N_2)$.
:::

::: {.definition ref="def:lec04:indeterminate"}
**Неопределенность** — частное, произведение, сумма или разность б.м. и/или б.б., предел которых не определен типами частей: $\frac00$, $\frac\infty\infty$, $\infty - \infty$, $0 \cdot \infty$.
:::

::: {.proposition ref="prop:lec04:standard"}
1. $q^n \to 0$ ($|q| < 1$), $\to +\infty$ ($q > 1$), $\to \infty$ ($q < -1$), $= 1$ ($q = 1$).
2. $\sqrt[n]{a} \to 1$ ($a > 0$).
3. $\sqrt[n]{n} \to 1$.
4. $\frac{n^k}{a^n} \to 0$ ($a > 1$).
5. $\frac{a^n}{n!} \to 0$; $\frac{n!}{n^n} \to 0$.

*Идея:* Бернулли или один член бинома + теорема о двух милиционерах; для $\frac{a^n}{n!}$ — множители $\frac{|a|}{j} \le \frac12$ при $j > 2|a|$.
:::

# 5. Точные грани и число $e$

::: {.axiom ref="ax:lec05:continuity"}
Если $A, B \subseteq \R$ непусты и $a \le b$ для всех $a \in A$, $b \in B$, то $\exists c \in \R$: $a \le c \le b$ для всех $a \in A$, $b \in B$.
:::

::: {.definition ref="def:lec05:bounded-set"}
**Ограниченное сверху** множество $A \subseteq \R$: $\exists C \in \R\ \forall a \in A\colon a \le C$ (нестрого).

- **Снизу**: $a \ge C$.
- **Ограниченное** — и сверху, и снизу.
:::

::: {.definition ref="def:lec05:upper-bound"}
**Верхняя грань** множества $A$ — число $c$ с $c \ge a$ для всех $a \in A$.
:::

::: {.definition ref="def:lec05:sup"}
**Точная верхняя грань** (супремум) $\sup A$ — наименьшая из верхних граней ограниченного сверху множества $A$.
:::

::: {.proposition ref="prop:lec05:max"}
Если существует $\max A$, то $\sup A = \max A$.
:::

::: {.theorem ref="thm:lec05:sup-exists"}
Непустое ограниченное сверху $A \subseteq \R$ имеет $\sup A$.

*Идея:* аксиома непрерывности для $A$ и множества $B$ всех его верхних граней; разделяющее $c$ — верхняя грань, не большая любой другой.
:::

::: {.definition ref="def:lec05:inf"}
**Нижняя грань** — число $c$ с $c \le a$ для всех $a \in A$.

**Точная нижняя грань** (инфимум) $\inf A$ — наибольшая из нижних граней.
:::

::: {.corollary ref="cor:lec05:inf-exists"}
Непустое ограниченное снизу множество имеет $\inf A = -\sup(-A)$.
:::

::: {.proposition ref="prop:lec05:sup-eps"}
$s = \sup A$ ($A \ne \varnothing$) $\Leftrightarrow$ выполнены оба условия:

1. $a \le s$ для всех $a \in A$;
2. $\forall \varepsilon > 0\ \exists a \in A\colon a > s - \varepsilon$.

Для $\inf$ — симметрично.

*Идея:* $s - \varepsilon$ не может быть верхней гранью; обратно, верхняя грань $c < s$ противоречит (2) при $\varepsilon = s - c$.
:::

::: {.theorem ref="thm:lec05:weierstrass"}
Неубывающая ограниченная сверху последовательность сходится, и $\lim a_n = \sup a_n$.

*Идея:* если $a_N > \sup - \varepsilon$, то по монотонности это верно при всех $n > N$; если такого $N$ нет, то $\sup - \varepsilon$ — верхняя грань меньше супремума.
:::

::: {.corollary ref="cor:lec05:weierstrass-dec"}
Невозрастающая ограниченная снизу последовательность сходится к $\inf a_n$.
:::

::: {.proposition ref="prop:lec05:monotone-infinite"}
- Неубывающая неограниченная сверху последовательность стремится к $+\infty$.
- Невозрастающая неограниченная снизу — к $-\infty$.
:::

::: {.theorem ref="thm:lec05:e"}
$\left(1 + \frac1n\right)^n$ сходится.

*Идея:*

- возрастает — отношение соседних членов $\frac{n+2}{n+1}\left(1 - \frac{1}{(n+1)^2}\right)^n > 1$ по Бернулли;
- ограничена числом $3$ — бином и телескопическая сумма;
- дальше теорема Вейерштрасса.
:::

::: {.definition ref="def:lec05:e"}
**Число $e$** $= \lim\limits_{n \to \infty} \left(1 + \frac1n\right)^n \approx 2{,}718$.
:::

::: {.definition ref="def:lec05:subsequence"}
**Подпоследовательность** $(a_n)$ — последовательность $b_k = a_{n_k}$, где $n_1 < n_2 < n_3 < \dots$
:::

::: {.lemma ref="lem:lec05:nk"}
$n_k \ge k$ при всех $k$ (индукция).
:::

::: {.proposition ref="prop:lec05:subseq-limit"}
Если $a_n \to a$, то $a_{n_k} \to a$ (так же для $\pm\infty$).

*Идея:* $K = N$, так как $n_k \ge k$.
:::

::: {.corollary ref="cor:lec05:divergence"}
Расходящаяся подпоследовательность или две подпоследовательности с разными пределами означают расходимость $(a_n)$.
:::

::: {.proposition ref="prop:lec05:e-power"}
$\left(1 + \frac kn\right)^n \to e^k$, $\left(1 - \frac kn\right)^n \to e^{-k}$, $k \in \N$.

*Идея:* $1 + \frac kn = \prod_{j=0}^{k-1}\left(1 + \frac{1}{n+j}\right)$; для второго — $1 - \frac kn = 1 \Big/ \left(1 + \frac{k}{n - k}\right)$ и сдвиг номера на $k$.
:::

::: {.proposition ref="prop:lec05:root"}
Если $y_n \ge 0$, $y_n \to y$, то $\sqrt[k]{y_n} \to \sqrt[k]{y}$.

*Идея:* $\left|\sqrt[k]{y_n} - \sqrt[k]{y}\right| \le \frac{|y_n - y|}{(\sqrt[k]{y})^{k-1}}$ при $y > 0$; при $y = 0$ — $\sqrt[k]{y_n} < \varepsilon$, как только $y_n < \varepsilon^k$.
:::

# 6. Критерий Коши и частичные пределы

::: {.theorem ref="thm:lec06:bw"}
У ограниченной последовательности есть сходящаяся подпоследовательность.

*Идея:*

- деление пополам с сохранением половины, где бесконечно много членов;
- концы вложенных отрезков сходятся к общему пределу по теореме Вейерштрасса;
- выбранные члены зажаты между концами.
:::

::: {.proposition ref="prop:lec06:unbounded-subseq"}
Неограниченная сверху (снизу) последовательность имеет подпоследовательность, стремящуюся к $+\infty$ ($-\infty$).
:::

::: {.corollary ref="cor:lec06:any-subseq"}
У любой последовательности есть подпоследовательность с конечным пределом или пределом $\pm\infty$.
:::

::: {.definition ref="def:lec06:fundamental"}
**Фундаментальная последовательность** (последовательность Коши):
$$\forall \varepsilon > 0\ \exists N = N(\varepsilon)\ \forall m, n > N\colon |a_m - a_n| < \varepsilon.$$
:::

::: {.lemma ref="lem:lec06:fundamental-bounded"}
Фундаментальная последовательность ограничена.

*Идея:* $\varepsilon = 1$, $m = N + 1$; границы $\min(a_1, \dots, a_N, a_{N+1}) - 1$ и $\max(a_1, \dots, a_N, a_{N+1}) + 1$.
:::

::: {.theorem ref="thm:lec06:cauchy"}
Последовательность сходится $\Leftrightarrow$ она фундаментальна.

*Идея:*

- «$\Rightarrow$» — $\frac\varepsilon2$ и неравенство треугольника;
- «$\Leftarrow$» — ограниченность, Больцано–Вейерштрасс дает $a_{n_k} \to a$, затем $|a_n - a| \le |a_n - a_{n_k}| + |a_{n_k} - a|$.
:::

::: {.definition ref="def:lec06:partial-limit"}
**Частичный предел** — предел (конечный или $\pm\infty$) какой-либо подпоследовательности.
:::

::: {.definition ref="def:lec06:limit-point"}
**Предельная точка** — число $a$, в любой окрестности $U_\varepsilon(a)$ которого лежит бесконечно много членов (бесконечно много номеров $n$).
:::

::: {.theorem ref="thm:lec06:partial-limit-point"}
Число $a$ — частичный предел $\Leftrightarrow$ $a$ — предельная точка.

*Идея:* «$\Leftarrow$» — из $U_{1/k}(a)$ выбираем $a_{n_k}$ с $n_k > n_{k-1}$, затем теорема о двух милиционерах.
:::

::: {.proposition ref="prop:lec06:closed"}
Если в любой окрестности $U_\varepsilon(s)$ числа $s \in \R$ есть частичный предел последовательности $(a_n)$, то $s$ — тоже частичный предел $(a_n)$.

*Идея:* для частичного предела $\ell$ с $|\ell - s| < \frac\varepsilon2$ имеем $U_{\varepsilon/2}(\ell) \subset U_\varepsilon(s)$, поэтому $s$ — предельная точка.
:::

::: {.proposition ref="prop:lec06:split"}
Если номера разбиты на конечное число бесконечных частей и подпоследовательность $j$-й части стремится к $L_j \in \R \cup \{-\infty, +\infty\}$, то частичные пределы — ровно $L_1, \dots, L_p$.

*Идея:* у сходящейся подпоследовательности бесконечно много номеров в одной части; единственность предела.
:::

::: {.definition ref="def:lec06:limsup"}
**Верхний предел** $\varlimsup\limits_{n \to \infty} a_n$ — наибольший из частичных пределов.

**Нижний** $\varliminf\limits_{n \to \infty} a_n$ — наименьший из них ($-\infty <$ числа $< +\infty$).
:::

::: {.theorem ref="thm:lec06:limsup-exists" status="без доказательства"}
Верхний и нижний пределы существуют у любой последовательности (возможно, $\pm\infty$).
:::

::: {.proposition ref="prop:lec06:limsup-sup"}
Для ограниченной последовательности $\inf a_n \le \varliminf a_n \le \varlimsup a_n \le \sup a_n$.
:::

# 7. Предел функции

::: {.definition ref="def:lec07:function"}
**Функция** $f\colon X \to Y$ ($X, Y \subseteq \R$) сопоставляет каждому $x \in X$ ровно одно $f(x) \in Y$.

- $D_f = X$ — область определения.
- $E_f = f(X)$ — множество значений ($Y$ может быть больше $E_f$).
:::

::: {.definition ref="def:lec07:punctured"}
**Проколотая окрестность** $\mathring{U}_\delta(x_0) = (x_0 - \delta; x_0) \cup (x_0; x_0 + \delta)$, то есть $0 < |x - x_0| < \delta$.
:::

::: {.definition ref="def:lec07:cauchy-limit"}
**Предел по Коши** ($f$ определена в $\mathring{U}_r(x_0)$): $\lim\limits_{x \to x_0} f(x) = A$, если
$$\forall \varepsilon > 0\ \exists \delta = \delta(\varepsilon) > 0\ \forall x \in \mathring{U}_\delta(x_0)\colon |f(x) - A| < \varepsilon.$$
:::

::: {.definition ref="def:lec07:heine-limit"}
**Предел по Гейне** ($f$ определена в $\mathring{U}_r(x_0)$): $f(x_n) \to A$ для любой последовательности Гейне — $x_n \in D_f$, $x_n \ne x_0$, $x_n \to x_0$.
:::

::: {.theorem ref="thm:lec07:cauchy-heine"}
Определения по Коши и по Гейне равносильны.

*Идея:*

- «$\Rightarrow$» — номер $N(\delta(\varepsilon))$;
- «$\Leftarrow$» — от противного: в $\mathring{U}_{1/k}(x_0)$ берем $x_k$ с $|f(x_k) - A| \ge \varepsilon_0$, по теореме о двух милиционерах $x_k \to x_0$, противоречие с определением Гейне.
:::

::: {.corollary ref="cor:lec07:uniqueness"}
Предел функции в точке единствен.

*Идея:* одна последовательность Гейне и единственность предела последовательности.
:::

::: {.theorem ref="thm:lec07:arithmetic"}
Если $f \to A$, $g \to B$ при $x \to x_0$, то:

- $f \pm g \to A \pm B$;
- $fg \to AB$;
- $\frac fg \to \frac AB$ при $B \ne 0$ и $g \ne 0$ в некоторой $\mathring{U}_{\delta_0}(x_0)$.

*Идея:* по Гейне сводится к арифметике последовательностей.
:::

::: {.theorem ref="thm:lec07:inequalities"}
1. Если $f \ge g$ в $\mathring{U}_{\delta_0}(x_0)$, $f \to A$, $g \to B$, то $A \ge B$.
2. Если $f \le g \le h$ в $\mathring{U}_{\delta_0}(x_0)$ и $f, h \to A$, то $g \to A$ (о двух милиционерах).

*Идея:* по Гейне; члены последовательности Гейне попадают в $\mathring{U}_{\delta_0}(x_0)$ с некоторого номера.
:::

::: {.theorem ref="thm:lec07:composite"}
Пусть $f(x) \to A$ при $x \to x_0$, $g(y) \to B$ при $y \to A$ и выполнено одно из условий:

1. $g(A) = B$;
2. $f(x) \ne A$ в некоторой $\mathring{U}_{\delta_0}(x_0)$.

Тогда $g(f(x)) \to B$. Без условий неверно: $f \equiv 0$, $g(y) = |\operatorname{sign} y|$.

*Идея:* по Гейне $y_n = f(x_n) \to A$; опасны члены $y_n = A$:

1. при $g(A) = B$ их значения равны $B$ (подпоследовательность, постоянная $B$);
2. при $f \ne A$ около $x_0$ их конечное число.
:::

::: {.corollary ref="cor:lec07:two-sequences"}
Если на двух последовательностях Гейне значения $f$ стремятся к разным числам или на одной расходятся, то конечного предела в точке $x_0$ нет (бесконечный может быть: у $\frac{1}{x^2}$ в нуле $f(x_n) \to +\infty$).
:::

# 8. Замечательные пределы

::: {.lemma ref="lem:lec08:sin-estimate"}
1. $\sin x < x < \operatorname{tg} x$ при $0 < x < \frac\pi2$.
2. $|\sin x| \le |x|$ при всех $x$.

*Идея:* площади треугольника $OAB$, сектора $OAB$ и треугольника $OAC$ на единичной окружности ($A = (1, 0)$, $C$ — на касательной в $A$).
:::

::: {.theorem ref="thm:lec08:first-remarkable"}
$\lim\limits_{x \to 0} \dfrac{\sin x}{x} = 1$ (угол в радианах).

*Идея:* $\cos x < \frac{\sin x}{x} < 1$ в $\mathring{U}_{\pi/2}(0)$ (лемма, четность), $\cos x \to 1$ (не значение, а предел — отдельно), теорема о двух милиционерах.
:::

::: {.proposition ref="prop:lec08:sin-cos" status="на лекции не доказывалось"}
1. $\sin x \to 0$, $\cos x \to 1$ при $x \to 0$.
2. Более того, $\sin x \to \sin x_0$, $\cos x \to \cos x_0$ при $x \to x_0$.

*Идея:*

1. $0 \le 1 - \cos x = 2\sin^2\frac x2 \le \frac{x^2}{2}$ и милиционеры.
2. В общей точке — формулы разности и $|\sin t| \le |t|$, $\delta = \varepsilon$.
:::

::: {.corollary ref="cor:lec08:consequences" status="на лекции не доказывалось"}
При $x \to 0$:

1. $\frac{\sin kx}{x} \to k$;
2. $\frac{\operatorname{tg} x}{x} \to 1$;
3. $\frac{1 - \cos x}{x^2} \to \frac12$.

*Идея:* при $k = 0$ функция равна нулю, при $k \ne 0$ — замена $y = kx$ (условие 2 теоремы о сложной функции); $1 - \cos x = 2\sin^2\frac x2$.
:::

::: {.definition ref="def:lec08:local"}
**Ограниченная в окрестности** $x_0$ функция:
$$\exists C > 0\ \exists \delta > 0\ \forall x \in \mathring{U}_\delta(x_0)\colon |f(x)| < C.$$

**Отделимая от нуля** в окрестности $x_0$:
$$\exists c > 0\ \exists \delta > 0\ \forall x \in \mathring{U}_\delta(x_0)\colon |f(x)| > c.$$
:::

::: {.proposition ref="prop:lec08:local" status="на лекции не доказывалось"}
Если $\lim_{x \to x_0} f(x) = A \in \R$, то:

1. $|f(x)| < |A| + 1$ около $x_0$;
2. если $A \ne 0$, то $|f(x)| > \frac{|A|}{2}$ около $x_0$.

В пределе частного условие $g \ne 0$ около $x_0$ следует из $B \ne 0$.

*Идея:* определение Коши с $\varepsilon = 1$ и $\varepsilon = \frac{|A|}{2}$, неравенство треугольника.
:::

::: {.corollary ref="cor:lec08:sign" status="на лекции не доказывалось"}
Если $\lim_{x \to x_0} f(x) = A > 0$, то $f(x) > \frac A2 > 0$ в некоторой $\mathring{U}_\delta(x_0)$ (аналогично для $A < 0$).
:::

::: {.definition ref="def:lec08:infinity-nbhd"}
**Окрестности бесконечности** ($C > 0$):

- $U_C(+\infty) = (C; +\infty)$;
- $U_C(-\infty) = (-\infty; -C)$;
- $U_C(\infty) = (-\infty; -C) \cup (C; +\infty)$.
:::

::: {.definition ref="def:lec08:general-limit"}
**Предел в общем виде:** $\lim_{x \to a} f(x) = b$, если для любой окрестности $b$ найдется окрестность $a$ (для $x_0$ — проколотая), при всех $x$ из которой $f(x)$ лежит в окрестности $b$. Здесь $a \in \{x_0, +\infty, -\infty, \infty\}$, $b \in \{A, +\infty, -\infty, \infty\}$, всего 16 определений.

Например:

- $\lim_{x \to \infty} f(x) = A$: $\forall \varepsilon > 0\ \exists C > 0\ \forall x\colon |x| > C \Rightarrow |f(x) - A| < \varepsilon$;
- $\lim_{x \to x_0} f(x) = \infty$: $\forall M > 0\ \exists \delta > 0\ \forall x \in \mathring{U}_\delta(x_0)\colon |f(x)| > M$.

Определение Гейне, арифметика конечных пределов и теорема о сложной функции переносятся; условия 1–2 теоремы о сложной функции нужны только при конечном $A$. Предельный переход в неравенствах и теорема о двух милиционерах сохраняются для пределов из $\R \cup \{-\infty, +\infty\}$.

Предел при $x \to \infty$ есть $\Leftrightarrow$ равны пределы при $x \to +\infty$ и $x \to -\infty$.
:::

::: {.definition ref="def:lec08:small-large"}
**Бесконечно малая** при $x \to a$: $\lim_{x \to a} f(x) = 0$; **бесконечно большая**: $\lim_{x \to a} f(x) = \infty$.
:::

::: {.proposition ref="prop:lec08:small-large" status="на лекции не доказывалось"}
При $x \to a$:

1. $\frac{1}{\text{б.б.}}$ — б.м.;
2. $\frac{1}{\text{б.м.}}$ — б.б., если $f \ne 0$ около $a$;
3. (ограниченная около $a$)$\cdot$(б.м.) — б.м.

*Идея:* по Гейне достаточно применить свойства бесконечно малых и бесконечно больших последовательностей к $f(x_n)$.
:::

::: {.theorem ref="thm:lec08:second-remarkable"}
$\lim\limits_{x \to \infty} \left(1 + \dfrac1x\right)^x = e$.

*Идея:*

- при $x \to +\infty$, $n = [x]$: $\left(1 + \frac{1}{n + 1}\right)^n < \left(1 + \frac1x\right)^x < \left(1 + \frac1n\right)^{n + 1}$, обе границы $\to e$ по определению $e$, милиционеры (по Гейне);
- при $x \to -\infty$ замена $x = -y$: $\left(1 - \frac1y\right)^{-y} = \left(1 + \frac{1}{y - 1}\right)^{y - 1}\left(1 + \frac{1}{y - 1}\right)$.
:::

::: {.corollary ref="cor:lec08:e-alpha"}
$\left(1 + \frac\alpha x\right)^x \to e^\alpha$ при $x \to \infty$ для любого $\alpha \in \R$.

*Идея:* при $\alpha = 0$ выражение равно $1$; при $\alpha \ne 0$ — $\left(\left(1 + \frac{1}{x/\alpha}\right)^{x/\alpha}\right)^\alpha$, замена $t = \frac x\alpha$.
:::

::: {.corollary ref="cor:lec08:e-zero"}
$(1 + x)^{1/x} \to e$ при $x \to 0$.

*Идея:* замена $y = \frac1x \to \infty$.
:::

::: {.corollary ref="cor:lec08:log"}
$\frac{\ln(1 + x)}{x} \to 1$ при $x \to 0$.

*Идея:* $= \ln (1 + x)^{1/x} \to \ln e$.
:::

::: {.corollary ref="cor:lec08:exp"}
$\frac{e^x - 1}{x} \to 1$ при $x \to 0$.

*Идея:* замена $y = e^x - 1$, $x = \ln(1 + y)$, $y \ne 0$ при $x \ne 0$.
:::

::: {.corollary ref="cor:lec08:power"}
$\frac{(1 + x)^\alpha - 1}{x} \to \alpha$ при $x \to 0$, $\alpha \in \R$.

*Идея:* при $\alpha = 0$ числитель равен нулю; при $\alpha \ne 0$ — $(1 + x)^\alpha = e^{\alpha \ln(1 + x)}$, разделить и умножить на $\alpha \ln(1 + x)$ и применить следствия 3 и 4.
:::

::: {.proposition ref="prop:lec08:roots" status="на лекции не доказывалось"}
1. $\sqrt x \to \sqrt{x_0}$ при $x \to x_0 > 0$.
2. $\sqrt[3]{x} \to \sqrt[3]{x_0}$ при любом $x_0$.

*Идея:*

1. $|\sqrt x - \sqrt{x_0}| \le \frac{|x - x_0|}{\sqrt{x_0}}$.
2. Для кубического корня при $x_0 \ne 0$ — $a^2 + ab + b^2 \ge \frac34 b^2$; при $x_0 = 0$ — $|\sqrt[3]{x}| < \varepsilon$ при $|x| < \varepsilon^3$.
:::

# 9. О-символика и непрерывность

::: {.definition ref="def:lec09:o"}
**О-символика** при $x \to a$ (считаем, что $g \ne 0$ около $a$):

- $f = o(g)$, если $\frac fg \to 0$;
- $f = O(g)$, если $\frac fg$ ограничена в некоторой окрестности $a$.

Подробная запись $f = O(g)$ при $a = x_0$ (при $a = +\infty$ вместо окрестности — $\exists M_0\ \forall x > M_0$):
$$\exists C > 0\ \exists \delta_0 > 0\ \forall x \in \mathring{U}_{\delta_0}(x_0)\colon \left|\frac{f(x)}{g(x)}\right| \le C.$$

В частности, $o(1)$ — бесконечно малая, $O(1)$ — ограниченная около $a$.
:::

::: {.proposition ref="prop:lec09:o-rules" status="на лекции не доказывалось"}
При $x \to a$ (одно и то же $a$); равенства читаются слева направо:

1. $o(g) \pm o(g) = o(g)$ и $c \cdot o(g) = o(g)$.
2. $O(g) \pm O(g) = O(g)$.
3. $o(g) = O(g)$, обратное неверно.
4. $o(g) \cdot O(h) = o(gh)$, $O(g) \cdot O(h) = O(gh)$, $h \cdot o(g) = o(hg)$.
5. $|o(g)|^\alpha = o(|g|^\alpha)$ и $|O(g)|^\alpha = O(|g|^\alpha)$ при $\alpha > 0$.
6. $o(O(g)) = O(o(g)) = o(g)$.
7. При $x \to 0$ для целых $0 \le m < n$: $o(x^n) = o(x^m)$ и $x^m \cdot o(x^n) = o(x^{m+n})$.

*Идея:* отношения и арифметика предела, «ограниченная · б.м. = б.м.».
:::

::: {.definition ref="def:lec09:equivalent"}
**Эквивалентные функции** (при $g \ne 0$ около $a$): $f \sim g$ при $x \to a$, если $\frac{f(x)}{g(x)} \to 1$.
:::

::: {.proposition ref="prop:lec09:equiv-props"}
При $x \to a$:

1. $\sim$ на функциях, ненулевых около точки, рефлексивно, симметрично, транзитивно.
2. Если $f_1 \sim f_2$ и $g \ne 0$ около точки, то $f_1 g \sim f_2 g$ и $\frac{g}{f_1} \sim \frac{g}{f_2}$.
3. Если $f \sim f_1$ и $g \sim g_1$, то $fg \sim f_1 g_1$ и $\frac fg \sim \frac{f_1}{g_1}$.

*Идея:* в отношении $\frac{f_1 g}{f_2 g}$ множитель $g$ сокращается; транзитивность — $\frac fh = \frac fg \cdot \frac gh$.
:::

::: {.theorem ref="thm:lec09:replacement"}
Если $f \sim f_1$ при $x \to a$, то существуют одновременно (конечные или бесконечные) и равны пределы:

- $\lim f$ и $\lim f_1$;
- $\lim f h$ и $\lim f_1 h$;
- $\lim \frac hf$ и $\lim \frac h{f_1}$.

В суммах заменять слагаемые на эквивалентные нельзя.

*Идея:* $f = \frac{f}{f_1} \cdot f_1$, $\frac{f}{f_1} \to 1$.
:::

::: {.proposition ref="prop:lec09:table"}
При $x \to 0$:

- $\sin x \sim x$;
- $\operatorname{tg} x \sim x$;
- $1 - \cos x \sim \frac{x^2}{2}$;
- $\ln(1 + x) \sim x$;
- $e^x - 1 \sim x$;
- $(1 + x)^\alpha - 1 \sim \alpha x$ при $\alpha \ne 0$.

Частные случаи последней: $\sqrt{1 + x} - 1 \sim \frac x2$, $\sqrt[3]{1 + x} - 1 \sim \frac x3$, $(1 + x)^n - 1 \sim nx$.

*Идея:* замечательные пределы; для корней и $n$ — сопряженное, неполный квадрат, бином.
:::

::: {.proposition ref="prop:lec09:substitution"}
Пусть $u(x) \to 0$ при $x \to a$ и $u \ne 0$ около $a$. Тогда:

- из $f(y) \sim g(y)$ при $y \to 0$ следует $f(u(x)) \sim g(u(x))$;
- из $h(y) = o(y^k)$ при $y \to 0$ следует $h(u(x)) = o(u(x)^k)$.

*Идея:* теорема о пределе сложной функции, условие 2.
:::

::: {.theorem ref="thm:lec09:equiv-o" status="на лекции не доказывалось"}
$f \sim g \Leftrightarrow f = g + o(g)$.

*Идея:* $\frac{f - g}{g} = \frac fg - 1$.
:::

::: {.corollary ref="cor:lec09:main-part" status="на лекции не доказывалось"}
Если $h = o(f)$, то $f + h \sim f$.
:::

::: {.definition ref="def:lec09:main-part"}
**Главная часть** $f$ при $x \to 0$ — функция $c x^k$, $c \ne 0$, с $f \sim c x^k$. Она единственна.

При $x \to x_0$ главную часть ищут в виде $c(x - x_0)^k$, при $x \to +\infty$, $x \to -\infty$, $x \to \infty$ — в виде $c x^k$.
:::

::: {.definition ref="def:lec09:continuous"}
**Непрерывность в точке:** $f$, определенная в окрестности $x_0$, непрерывна в $x_0$, если $\lim_{x \to x_0} f(x) = f(x_0)$. На языке $\varepsilon$–$\delta$ (окрестность не проколотая):
$$\forall \varepsilon > 0\ \exists \delta > 0\ \forall x\colon |x - x_0| < \delta \Rightarrow |f(x) - f(x_0)| < \varepsilon.$$
:::

::: {.proposition ref="prop:lec09:heine" status="на лекции не доказывалось"}
$f$ непрерывна в $x_0$ $\Leftrightarrow$ $f(x_n) \to f(x_0)$ для любой последовательности $x_n \to x_0$ из окрестности (равенство $x_n = x_0$ разрешено).

*Идея:*

- «$\Rightarrow$» — из определения по $\delta$ находим номер;
- «$\Leftarrow$» — частный случай: последовательности Гейне и теорема Коши–Гейне.
:::

::: {.definition ref="def:lec09:one-sided"}
**Односторонние пределы** функции $f$ в точке $x_0$:

- слева, $\lim\limits_{x \to x_0 - 0} f(x) = f(x_0 - 0) = A$, если $\forall \varepsilon > 0\ \exists \delta > 0\ \forall x \in (x_0 - \delta;\ x_0)\colon |f(x) - A| < \varepsilon$;
- справа, $f(x_0 + 0)$, — то же с $x \in (x_0;\ x_0 + \delta)$.
:::

::: {.theorem ref="thm:lec09:one-sided" status="на лекции не доказывалось"}
Если $f$ определена в $\mathring{U}_r(x_0)$, то $\lim_{x \to x_0} f(x) = A \Leftrightarrow f(x_0 - 0) = f(x_0 + 0) = A$.

*Идея:* «$\Leftarrow$» — $\delta = \min(\delta_1, \delta_2)$.
:::

::: {.definition ref="def:lec09:discontinuity"}
**Точка разрыва** $f$ — точка $x_0$, в проколотой окрестности которой $f$ определена, а в самой $x_0$ не непрерывна (в том числе не определена).
:::

::: {.definition ref="def:lec09:kinds"}
**Классификация точек разрыва** $x_0$:

- **устранимый разрыв** — $\lim_{x \to x_0} f(x)$ конечен, но $\ne f(x_0)$ или $f(x_0)$ нет (возможно доопределение по непрерывности);
- **разрыв первого рода** (скачок) — $f(x_0 - 0)$ и $f(x_0 + 0)$ конечны и различны;
- **разрыв второго рода** — всё остальное: хотя бы один односторонний предел не существует или бесконечен.
:::

::: {.definition ref="def:lec09:asymptotes"}
**Асимптоты** графика $f$:

- **вертикальная** $x = x_0$ — хотя бы один из $\lim_{x \to x_0 \pm 0} f(x)$ равен $+\infty$, $-\infty$ или $\infty$;
- **наклонная** $y = kx + b$ при $x \to +\infty$ (при $x \to -\infty$) — $f(x) - (kx + b) \to 0$; при $k = 0$ она горизонтальная.
:::

::: {.theorem ref="thm:lec09:oblique" status="на лекции не доказывалось"}
Прямая $y = kx + b$ — наклонная асимптота при $x \to +\infty$ тогда и только тогда, когда существуют конечные пределы
$$k = \lim_{x \to +\infty} \frac{f(x)}{x}, \qquad b = \lim_{x \to +\infty}(f(x) - kx).$$

*Идея:*

- «$\Rightarrow$» — $\frac{f(x)}{x} - k = (f(x) - kx) \cdot \frac1x \to b \cdot 0$;
- «$\Leftarrow$» — определение.
:::

::: {.corollary ref="cor:lec09:unique" status="на лекции не доказывалось"}
При $x \to +\infty$ (и при $x \to -\infty$) наклонная асимптота не более чем одна.

*Идея:* $k$ и $b$ — пределы, а предел единствен.
:::

# 10. Функции, непрерывные на отрезке

::: {.theorem ref="thm:lec10:arithmetic"}
Сумма, разность, произведение непрерывных в $x_0$ функций непрерывны в $x_0$; частное — при $g(x_0) \ne 0$.

*Идея:* арифметика предела функции.
:::

::: {.theorem ref="thm:lec10:composite"}
1. Если $f(x) \to A$ при $x \to x_0$ и $g$ непрерывна в $A$, то $g(f(x)) \to g(A)$.
2. Если $f$ непрерывна в $x_0$, $g$ — в $f(x_0)$, то $g \circ f$ непрерывна в $x_0$.
:::

::: {.definition ref="def:lec10:one-sided"}
**Непрерывность справа (слева)** в $x_0$: $f(x_0 + 0) = f(x_0)$ (соответственно $f(x_0 - 0) = f(x_0)$).
:::

::: {.definition ref="def:lec10:on-interval"}
**Непрерывность на отрезке** $[a;\ b]$: непрерывность в каждой точке $(a;\ b)$, справа в $a$ и слева в $b$; «$f$ непрерывна» — непрерывна на области определения.
:::

::: {.proposition ref="prop:lec10:elementary"}
Многочлены, рациональные функции, $\sin$, $\cos$, $\operatorname{tg}$, $\operatorname{ctg}$ непрерывны везде, где определены.

*Идея:*

- $x$ и константы непрерывны, дальше арифметика;
- $|\sin x - \sin x_0| \le |x - x_0|$;
- $\cos x = \sin\left(\frac\pi2 - x\right)$.
:::

::: {.theorem ref="thm:lec10:bolzano-cauchy"}
Если $f$ непрерывна на $[a;\ b]$, а $C$ лежит между $f(a)$ и $f(b)$, то $\exists c \in [a;\ b]\colon f(c) = C$.

*Идея:* при $C = f(a)$ или $C = f(b)$ годится конец отрезка; пусть $f(a) < C < f(b)$ (иначе рассмотреть $-f$ и $-C$). Делим пополам: если в середине $f = C$, точка найдена, иначе оставляем половину, где на левом конце $f < C$, на правом $f > C$. Концы сходятся к $c$, по Гейне и предельному переходу $f(c) \le C$ и $f(c) \ge C$.
:::

::: {.corollary ref="cor:lec10:zero"}
- $f$ непрерывна на $[a;\ b]$, $f(a) f(b) < 0$ $\Rightarrow$ $\exists c \in (a;\ b)\colon f(c) = 0$.
- Непрерывная на промежутке функция без нулей сохраняет знак.
:::

::: {.theorem ref="thm:lec10:weierstrass-bounded"}
Непрерывная на отрезке функция ограничена на нём.

*Идея:* от противного $|f(x_n)| > n$; Больцано–Вейерштрасс дает $x_{n_k} \to c \in [a;\ b]$, по непрерывности $f(x_{n_k}) \to f(c)$ — сходящаяся, а значит ограниченная последовательность.
:::

::: {.theorem ref="thm:lec10:weierstrass-max"}
Непрерывная на отрезке функция достигает наибольшего и наименьшего значений.

*Идея:* $M = \sup$ конечен; $M - \frac1n < f(x_n) \le M$, подпоследовательность $x_{n_k} \to x_0$, $f(x_0) = M$ по непрерывности и милиционерам.
:::

::: {.definition ref="def:lec10:inverse"}
**Обратная функция** к $f\colon X \to Y$ — $f^{-1}\colon Y \to X$ с $f^{-1}(f(x)) = x$ при всех $x \in X$ и $f(f^{-1}(y)) = y$ при всех $y \in Y$; существует, только если каждое $y$ — значение ровно в одной точке.
:::

::: {.definition ref="def:lec10:injection"}
**Инъекция** $f\colon X \to Y$: $x_1 \ne x_2 \Rightarrow f(x_1) \ne f(x_2)$.

- **Сюръекция**: $E_f = Y$.
- **Биекция** — и то и другое.
:::

# 11. Обратная функция, элементарные функции, производная

::: {.theorem ref="thm:lec11:inverse-continuous"}
Если $f$ непрерывна и строго монотонна на $[a;\ b]$, то существует $f^{-1}$ на отрезке с концами $f(a)$, $f(b)$, строго монотонная того же типа и непрерывная.

*Идея:*

- существование — теорема о промежуточном значении;
- единственность — строгая монотонность;
- непрерывность во внутренней точке $y_0 = f(x_0)$: уменьшив $\varepsilon$, считать $[x_0 - \varepsilon;\ x_0 + \varepsilon] \subseteq [a;\ b]$; $y_1 = f(x_0 - \varepsilon)$, $y_2 = f(x_0 + \varepsilon)$, $\delta = \min(|y_0 - y_1|,\ |y_2 - y_0|)$ (модули нужны для убывающей $f$); на концах отрезка — то же с одной стороны, непрерывность односторонняя.
:::

::: {.corollary ref="cor:lec11:inverse-interval" status="без доказательства"}
Если $f$ непрерывна и строго монотонна на промежутке $I$, то $E_f$ — промежуток, а $f^{-1}\colon E_f \to I$ непрерывна и монотонна того же типа.
:::

::: {.definition ref="def:lec11:arc"}
**Обратные тригонометрические функции.**

1. $\arcsin y$ ($y \in [-1;\ 1]$) — единственное $x \in \left[-\frac\pi2;\ \frac\pi2\right]$ с $\sin x = y$.
2. $\arccos y$ — $x \in [0;\ \pi]$ с $\cos x = y$.
3. $\operatorname{arctg} y$ ($y \in \R$) — $x \in \left(-\frac\pi2;\ \frac\pi2\right)$ с $\operatorname{tg} x = y$.
4. $\operatorname{arcctg} y$ — $x \in (0;\ \pi)$ с $\operatorname{ctg} x = y$.
:::

::: {.proposition ref="prop:lec11:arc"}
1. $\arcsin$ возрастает, $\arccos$ убывает (на $[-1;\ 1]$, значения $\left[-\frac\pi2;\ \frac\pi2\right]$ и $[0;\ \pi]$).
2. $\operatorname{arctg}$ возрастает, $\operatorname{arcctg}$ убывает на $\R$, $\operatorname{arctg} y \to \pm\frac\pi2$ при $y \to \pm\infty$; все четыре непрерывны.
3. $\arcsin$, $\operatorname{arctg}$ нечетны, $\arccos(-y) = \pi - \arccos y$.
4. $\arcsin y + \arccos y = \operatorname{arctg} y + \operatorname{arcctg} y = \frac\pi2$.

*Идея:* строгая монотонность сужений через формулы разности; затем теорема о непрерывности обратной.
:::

::: {.corollary ref="cor:lec11:arc-limits" status="на лекции не доказывалось"}
$\arcsin x \sim x$, $\operatorname{arctg} x \sim x$ при $x \to 0$.

*Идея:* замена $y = \arcsin x \to 0$, $y \ne 0$, и $\frac{y}{\sin y} \to 1$.
:::

::: {.definition ref="def:lec11:rational-power"}
**Рациональная степень:** $a^{p/q} = \sqrt[q]{a^p}$ при $a > 0$, $p \in \Z$, $q \in \N$ (не зависит от записи дроби).
:::

::: {.definition ref="def:lec11:exp"}
**Показательная функция** ($a > 0$, $a \ne 1$): $a^x = \lim a^{x_n}$ для любой последовательности рациональных $x_n \to x$; при $a = 1$ полагают $1^x = 1$.
:::

::: {.theorem ref="thm:lec11:exp" status="без доказательства"}
При $a > 0$, $a \ne 1$:

1. $a^{x+y} = a^x a^y$, $(a^x)^y = a^{xy}$, $(ab)^x = a^x b^x$;
2. $a^x$ строго возрастает при $a > 1$, убывает при $a < 1$;
3. непрерывна на $\R$;
4. множество значений $(0;\ +\infty)$.
:::

::: {.definition ref="def:lec11:log"}
**Логарифм** $\log_a\colon (0;\ +\infty) \to \R$ ($a > 0$, $a \ne 1$) — функция, обратная к $a^x$; $\ln = \log_e$.
:::

::: {.proposition ref="prop:lec11:log"}
1. $\log_a$ непрерывна, монотонна (как $a^x$), множество значений $\R$.
2. $\log_a(uv) = \log_a u + \log_a v$, $\log_a u^t = t\log_a u$.
3. $a^x = e^{x \ln a}$, $\log_a y = \frac{\ln y}{\ln a}$.

*Идея:* обратная к непрерывной монотонной на промежутке; тождества — из свойств $a^x$.
:::

::: {.definition ref="def:lec11:power"}
**Степенная функция:** $x^\alpha = e^{\alpha \ln x}$ при $x > 0$, $\alpha \in \R$.
:::

::: {.corollary ref="cor:lec11:power-limit" status="на лекции не доказывалось"}
Если $u \to A > 0$, $v \to B \in \R$, то $u^v \to A^B$.

*Идея:* $u^v = e^{v \ln u}$ и непрерывность $\ln$ и $e^x$.
:::

::: {.definition ref="def:lec11:derivative"}
**Производная:**
$$f'(x_0) = \lim\limits_{x \to x_0} \frac{f(x) - f(x_0)}{x - x_0} = \lim\limits_{h \to 0} \frac{f(x_0 + h) - f(x_0)}{h}$$
(предел конечен; $f$ определена в окрестности $x_0$).
:::

::: {.definition ref="def:lec11:tangent"}
**Касательная** в точке $(x_0;\ f(x_0))$: $y = f(x_0) + f'(x_0)(x - x_0)$.
:::

::: {.proposition ref="prop:lec11:table"}
1. $(x^n)' = nx^{n-1}$.
2. $(\sin x)' = \cos x$, $(\cos x)' = -\sin x$.
3. $(\operatorname{tg} x)' = \frac{1}{\cos^2 x}$.
4. $(a^x)' = a^x \ln a$ ($a > 0$).
5. $(\ln x)' = \frac1x$, $(\log_a x)' = \frac{1}{x \ln a}$ ($x > 0$, $a > 0$, $a \ne 1$).
6. $(x^\alpha)' = \alpha x^{\alpha - 1}$ ($x > 0$).

*Идея:* $x^n - x_0^n = (x - x_0)(x^{n-1} + \dots + x_0^{n-1})$; для остальных разностное отношение сводится к замечательному пределу: $\frac{\sin(h/2)}{h/2}$, $\frac{e^y - 1}{y}$, $\frac{\ln(1 + t)}{t}$, $\frac{(1 + t)^\alpha - 1}{t}$ с $t = \frac hx$.
:::

::: {.definition ref="def:lec11:differentiable"}
**Дифференцируемость** в $x_0$: $f(x) = f(x_0) + A(x - x_0) + o(x - x_0)$ при $x \to x_0$ для некоторого $A \in \R$.
:::

::: {.theorem ref="thm:lec11:criterion"}
$f$ дифференцируема в $x_0$ $\Leftrightarrow$ существует $f'(x_0)$; при этом $A = f'(x_0)$.

*Идея:* разделить равенство на $x - x_0$: разностное отношение равно $A + o(1)$.
:::

::: {.theorem ref="thm:lec11:continuous"}
Дифференцируемая в $x_0$ функция непрерывна в $x_0$. Обратное неверно: $|x|$.

*Идея:* в $f(x) = f(x_0) + f'(x_0)(x - x_0) + o(x - x_0)$ два последних слагаемых стремятся к нулю.
:::

::: {.theorem ref="thm:lec11:arithmetic"}
1. $(f \pm g)' = f' \pm g'$;
2. $(cf)' = cf'$;
3. $(fg)' = f'g + fg'$;
4. $\left(\frac fg\right)' = \frac{f'g - fg'}{g^2}$ ($g(x_0) \ne 0$).

*Идея:*

- для произведения вычесть и прибавить $f(x_0) g(x)$ и воспользоваться непрерывностью $g$;
- частное — как $f \cdot \frac1g$ через правило для сложной функции и $\left(\frac1y\right)' = -\frac{1}{y^2}$;
- $(cf)' = cf'$ — произведение с постоянной.
:::

::: {.theorem ref="thm:lec11:chain"}
Если $g$ дифференцируема в $x_0$, $f$ — в $g(x_0)$, то $(f \circ g)'(x_0) = f'(g(x_0))\, g'(x_0)$.

*Идея:* вспомогательная функция $\varphi(y) = \frac{f(y) - f(y_0)}{y - y_0}$, $\varphi(y_0) = f'(y_0)$, непрерывна в $y_0$, и $f(g(x)) - f(y_0) = \varphi(g(x))(g(x) - g(x_0))$ — без деления на $g(x) - g(x_0)$, которое может быть нулем.
:::

# 12. Дифференцирование, дифференциал, Ферма, Ролль, Лагранж

::: {.theorem ref="thm:lec12:inverse"}
Если $f$ непрерывна и строго монотонна в окрестности $x_0$, дифференцируема в $x_0$ и $f'(x_0) \ne 0$, то $f^{-1}$ дифференцируема в $y_0 = f(x_0)$ и $(f^{-1})'(y_0) = \frac{1}{f'(x_0)}$.

*Идея:* замена $x = f^{-1}(y)$: $\frac{f^{-1}(y) - f^{-1}(y_0)}{y - y_0} = \frac{x - x_0}{f(x) - f(x_0)}$, и $x \to x_0$ по непрерывности обратной, $x \ne x_0$.
:::

::: {.proposition ref="prop:lec12:arc-derivatives" status="на лекции не доказывалось"}
- $(\arcsin y)' = \frac{1}{\sqrt{1 - y^2}}$, $(\arccos y)' = -\frac{1}{\sqrt{1 - y^2}}$ ($|y| < 1$);
- $(\operatorname{arctg} y)' = \frac{1}{1 + y^2}$, $(\operatorname{arcctg} y)' = -\frac{1}{1 + y^2}$.

*Идея:* теорема о производной обратной; $\cos x = \sqrt{1 - \sin^2 x}$ при $|x| < \frac\pi2$, $\cos^2 x = \frac{1}{1 + \operatorname{tg}^2 x}$.
:::

::: {.definition ref="def:lec12:differential"}
**Дифференциал** $df(x_0) = f'(x_0)\,dx$, $dx = \Delta x$; $\Delta f = df + o(\Delta x)$.
:::

::: {.definition ref="def:lec12:one-sided"}
**Односторонние производные:** $f'_\pm(x_0) = \lim\limits_{h \to \pm 0} \frac{f(x_0 + h) - f(x_0)}{h}$. Производная существует $\Leftrightarrow$ $f'_-(x_0) = f'_+(x_0)$ (обе конечны).
:::

::: {.definition ref="def:lec12:extremum"}
**Локальный максимум (минимум)** $f$ в $x_0$: $f$ определена в окрестности $x_0$ и $f(x) \le f(x_0)$ ($\ge$) при всех $x$ из некоторой проколотой окрестности $\mathring{U}_\delta(x_0)$.

- **Строгий** — неравенство строгое.
- **Точки локального экстремума** — точки локального максимума и минимума.
:::

::: {.theorem ref="thm:lec12:fermat"}
Если $x_0$ — точка локального экстремума и $f'(x_0)$ существует, то $f'(x_0) = 0$. Обратное неверно ($x^3$ в нуле); производной может не быть ($|x|$ в нуле).

*Идея:* для максимума разностное отношение справа $\le 0$, слева $\ge 0$; односторонние пределы равны $f'(x_0)$, предельный переход.
:::

::: {.definition ref="def:lec12:critical"}
**Критическая (стационарная) точка:** $f'(x_0) = 0$.
:::

::: {.proposition ref="prop:lec12:max-min"}
Наибольшее и наименьшее значения непрерывной на $[a;\ b]$ функции достигаются в концах, в критических точках внутри отрезка или в точках, где производной нет.

*Идея:* Вейерштрасс + Ферма во внутренней точке.
:::

::: {.theorem ref="thm:lec12:rolle"}
$f$ непрерывна на $[a;\ b]$, дифференцируема на $(a;\ b)$, $f(a) = f(b)$ $\Rightarrow$ $\exists c \in (a;\ b)\colon f'(c) = 0$.

*Идея:* если наименьшее $m$ и наибольшее $M$ значения равны, $f$ постоянна; иначе одно из них отлично от $f(a) = f(b)$ и достигается внутри, там Ферма.
:::

::: {.theorem ref="thm:lec12:lagrange"}
$f$ непрерывна на $[a;\ b]$, дифференцируема на $(a;\ b)$ $\Rightarrow$ $f'(c) = \frac{f(b) - f(a)}{b - a}$ для некоторого $c \in (a;\ b)$: касательная параллельна хорде.

*Идея:* Ролль для $g(x) = f(x) - \lambda x$, где $\lambda$ подобрано из $g(a) = g(b)$.
:::

# 13. Монотонность, теорема Коши, выпуклость

::: {.proposition ref="prop:lec13:monotone-necessary"}
Если $f$ не убывает на интервале и дифференцируема в $x_0$, то $f'(x_0) \ge 0$.

*Идея:* разностное отношение неотрицательно.
:::

::: {.corollary ref="cor:lec13:roots"}
Пусть $f$ дифференцируема на интервале. Тогда между корнями $f$ лежит корень $f'$; если $f'$ имеет на этом интервале не больше $k$ корней, то $f$ — не больше $k + 1$.
:::

::: {.corollary ref="cor:lec13:constant"}
- $f' = 0$ на промежутке $\Rightarrow$ $f$ постоянна.
- $f' = g'$ $\Rightarrow$ $f = g + C$ (только на промежутке).
:::

::: {.corollary ref="cor:lec13:lipschitz"}
$|f'| \le M$ на промежутке $\Rightarrow$ $|f(x_2) - f(x_1)| \le M|x_2 - x_1|$.
:::

::: {.corollary ref="cor:lec13:derivative-limit"}
Если $f$ непрерывна справа в $x_0$, дифференцируема на $(x_0;\ x_0 + r)$ и $f'(x) \to A$ при $x \to x_0 + 0$, то $f'_+(x_0) = A$.

*Идея:* Лагранж на $[x_0;\ x_0 + h]$, средняя точка стремится к $x_0$.
:::

::: {.theorem ref="thm:lec13:monotone"}
$f$ непрерывна на промежутке, дифференцируема внутри:

- $f' \ge 0$ $\Rightarrow$ не убывает;
- $f' > 0$ $\Rightarrow$ строго возрастает (аналогично для $\le$, $<$).

Вместе с необходимым условием: на интервале $f$ не убывает $\Leftrightarrow$ $f' \ge 0$.

*Идея:* Лагранж на $[x_1;\ x_2]$.
:::

::: {.theorem ref="thm:lec13:extremum-first"}
$f$ непрерывна в $x_0$, дифференцируема в проколотой окрестности:

1. $f'$ меняет знак с $+$ на $-$ — строгий максимум;
2. с $-$ на $+$ — строгий минимум;
3. $f' > 0$ с обеих сторон или $f' < 0$ с обеих сторон — экстремума нет.

*Идея:* монотонность на $(x_0 - \delta;\ x_0]$ и $[x_0;\ x_0 + \delta)$.
:::

::: {.theorem ref="thm:lec13:cauchy"}
$f$, $g$ непрерывны на $[a;\ b]$, дифференцируемы на $(a;\ b)$, $g' \ne 0$ на $(a;\ b)$ $\Rightarrow$ $g(b) \ne g(a)$ и $\frac{f(b) - f(a)}{g(b) - g(a)} = \frac{f'(c)}{g'(c)}$ для некоторого $c \in (a;\ b)$.

*Идея:* Ролль для $f - Kg$; точка $c$ общая (Лагранж для $f$ и $g$ по отдельности может дать разные точки).
:::

::: {.proposition ref="prop:lec13:parametric"}
$x = \varphi(t)$, $y = \psi(t)$ на промежутке $T$, $\varphi$ непрерывна и строго монотонна на $T$, $t_0$ — внутренняя точка $T$, $\varphi$ и $\psi$ дифференцируемы в $t_0$, $\varphi'(t_0) \ne 0$ $\Rightarrow$ $y'_x = \frac{\psi'(t_0)}{\varphi'(t_0)}$.

*Идея:* производная обратной + сложной функции.
:::

::: {.definition ref="def:lec13:higher"}
**Производные высших порядков:** $f''(x_0) = (f')'(x_0)$ (нужна $f'$ в окрестности $x_0$), $f^{(n)} = \left(f^{(n-1)}\right)'$, $f^{(0)} = f$.
:::

::: {.proposition ref="prop:lec13:higher-table"}
1. $(e^x)^{(n)} = e^x$, $(a^x)^{(n)} = a^x \ln^n a$;
2. $(\sin x)^{(n)} = \sin\left(x + \frac{\pi n}{2}\right)$, $(\cos x)^{(n)} = \cos\left(x + \frac{\pi n}{2}\right)$;
3. $(x^\alpha)^{(n)} = \alpha(\alpha - 1)\cdots(\alpha - n + 1)x^{\alpha - n}$;
4. $\left(\frac1x\right)^{(n)} = \frac{(-1)^n n!}{x^{n+1}}$, $(\ln x)^{(n)} = \frac{(-1)^{n-1}(n-1)!}{x^n}$.

*Идея:* индукция.
:::

::: {.theorem ref="thm:lec13:leibniz"}
$(fg)^{(n)} = \sum_{k=0}^n C_n^k f^{(k)} g^{(n-k)}$.

*Идея:* индукция, правило произведения и правило Паскаля — как бином.
:::

::: {.definition ref="def:lec13:convex"}
**Выпуклость вниз** на промежутке $I$: на каждом $[x_1;\ x_2] \subseteq I$ график не выше хорды,
$$f(\lambda x_1 + (1 - \lambda)x_2) \le \lambda f(x_1) + (1 - \lambda) f(x_2).$$

- **Выпуклость вверх** — $\ge$.
- **Строгая** — строгие неравенства внутри.
:::

::: {.lemma ref="lem:lec13:slopes"}
$f$ выпукла вниз $\Leftrightarrow$ при $x_1 < x < x_2$ наклоны хорд
$$[x_1, x] \le [x_1, x_2] \le [x, x_2].$$
Каждое из трех неравенств, в том числе между крайними наклонами, по отдельности равносильно выпуклости.

*Идея:* наклон всей хорды — среднее взвешенное наклонов двух соседних.
:::

::: {.theorem ref="thm:lec13:convex-derivative"}
Для $f$, непрерывной на промежутке и дифференцируемой внутри:

1. выпукла вниз $\Leftrightarrow$ $f'$ не убывает;
2. $f'$ строго возрастает $\Rightarrow$ строго выпукла вниз.

*Идея:*

- «$\Rightarrow$» — в лемме о хордах устремить среднюю точку к концам;
- «$\Leftarrow$» — по Лагранжу наклоны соседних хорд равны $f'(\xi) \le f'(\eta)$.
:::

::: {.corollary ref="cor:lec13:convex-second"}
Пусть $f$ непрерывна на промежутке и дважды дифференцируема внутри него. Тогда $f$ выпукла вниз $\Leftrightarrow$ $f'' \ge 0$; $f'' > 0$ $\Rightarrow$ строго выпукла вниз (обратное неверно: $x^4$).
:::

::: {.corollary ref="cor:lec13:tangent"}
Выпуклая вниз функция не ниже своей касательной: $f(x) \ge f(x_0) + f'(x_0)(x - x_0)$.

Отсюда:

- $e^x \ge 1 + x$;
- $\ln x \le x - 1$;
- $(1 + x)^\alpha \ge 1 + \alpha x$ при $x > -1$, $\alpha \ge 1$.
:::

# 14. Точки перегиба, правило Лопиталя

::: {.definition ref="def:lec14:inflection"}
**Точка перегиба** $x_0$:

- $f$ определена в окрестности $x_0$ и непрерывна в $x_0$;
- имеет в $x_0$ конечную или бесконечную производную;
- для некоторого $\delta > 0$ выпукла вниз на $[x_0 - \delta;\ x_0]$ и вверх на $[x_0;\ x_0 + \delta]$ или наоборот.

Точкой перегиба называют и точку графика $(x_0;\ f(x_0))$.
:::

::: {.proposition ref="prop:lec14:inflection"}
1. Необходимое: если $f''$ существует и непрерывна в окрестности точки перегиба $x_0$, то $f''(x_0) = 0$ (обратное неверно: $x^4$).
2. Достаточное: $f$ непрерывна в $x_0$, имеет там конечную или бесконечную производную, а $f''$ в проколотой окрестности положительна с одной стороны и отрицательна с другой.

*Идея:* при $f''(x_0) > 0$ по сохранению знака $f'' > 0$ около $x_0$, и функция строго выпукла вниз с обеих сторон.
:::

::: {.theorem ref="thm:lec14:lhopital-zero"}
Пусть $a \in \R$ и:

- $f, g$ дифференцируемы на $(a - \delta;\ a)$, $g' \ne 0$;
- $f, g \to 0$ при $x \to a - 0$.

Если $\frac{f'}{g'} \to A$ ($A$ — число, $\pm\infty$ или $\infty$), то $\frac fg \to A$. Так же при $x \to a + 0$ и $x \to a$.

*Идея:* доопределить $f(a) = g(a) = 0$, теорема Коши на $[x;\ a]$ дает $\frac{f(x)}{g(x)} = \frac{f'(c(x))}{g'(c(x))}$, $c(x) \to a$ по милиционерам, затем предел сложной функции.
:::

::: {.theorem ref="thm:lec14:lhopital-at-infinity"}
То же для $\frac00$ при $x \to +\infty$ (и $-\infty$).

*Идея:* замена $x = \frac1t$; множители $-\frac{1}{t^2}$ в производных сокращаются.
:::

::: {.theorem ref="thm:lec14:lhopital-infinity"}
То же при $f, g \to \infty$ (достаточно $g \to \infty$) и $x \to a - 0$, $x \to a + 0$, $x \to a$.

*Идея:* сведение к $\frac00$ через $\frac1f$, $\frac1g$ не работает; теорема Коши на $[c;\ x]$ с фиксированным $c$ и $\frac fg = \frac{f(c)}{g} + \left(1 - \frac{g(c)}{g}\right)\frac{f(x) - f(c)}{g(x) - g(c)}$.
:::

::: {.theorem ref="thm:lec14:lhopital-infinity-at-infinity"}
То же для $\frac\infty\infty$ при $x \to +\infty$ (и $-\infty$).

*Идея:* замена $x = \frac1t$, как для $\frac00$.
:::

# 15. Неопределенности, формула Тейлора

::: {.proposition ref="prop:lec15:growth" status="на лекции не доказывалось"}
При $x \to +\infty$ ($\alpha, \beta > 0$, $a > 1$):

- $\frac{(\ln x)^\beta}{x^\alpha} \to 0$;
- $\frac{x^\alpha}{a^x} \to 0$.

*Идея:* Лопиталь для $\frac{\ln x}{x^\gamma}$ и $\frac{x}{b^x}$, затем возведение в степень.
:::

::: {.definition ref="def:lec15:taylor"}
**Многочлен Тейлора:** $T_n(x) = \sum_{k=0}^n \frac{f^{(k)}(x_0)}{k!}(x - x_0)^k$ (при $x_0 = 0$ — многочлен Маклорена); $R_n = f - T_n$.
:::

::: {.proposition ref="prop:lec15:taylor-property"}
$T_n^{(k)}(x_0) = f^{(k)}(x_0)$, $k = 0, \dots, n$, и это свойство определяет многочлен степени $\le n$ однозначно.

*Идея:* после $k$ дифференцирований многочлена $\sum a_j (x - x_0)^j$ при $x = x_0$ остается только $k!\,a_k$.
:::

::: {.theorem ref="thm:lec15:peano"}
Если $n \ge 1$ и существует $f^{(n)}(x_0)$, то $f(x) = T_n(x) + o((x - x_0)^n)$ при $x \to x_0$.

*Идея:* у $R$ нулевые производные до порядка $n$ в $x_0$; $n - 1$ раз правило Лопиталя для $\frac{R^{(k)}}{(x - x_0)^{n-k}}$, последнее отношение стремится к $R^{(n)}(x_0) = 0$ по определению производной.
:::

::: {.proposition ref="prop:lec15:maclaurin" status="на лекции не доказывалось"}
При $x \to 0$, $n \in \N$:

1. $e^x = \sum_{k=0}^n \frac{x^k}{k!} + o(x^n)$;
2. $\sin x = \sum_{k=0}^n \frac{(-1)^k x^{2k+1}}{(2k+1)!} + o(x^{2n+2})$;
3. $\cos x = \sum_{k=0}^n \frac{(-1)^k x^{2k}}{(2k)!} + o(x^{2n+1})$;
4. $\ln(1 + x) = \sum_{k=1}^n \frac{(-1)^{k-1}x^k}{k} + o(x^n)$;
5. $(1 + x)^\alpha = \sum_{k=0}^n C_\alpha^k x^k + o(x^n)$, $C_\alpha^k = \frac{\alpha(\alpha - 1)\cdots(\alpha - k + 1)}{k!}$, $C_\alpha^0 = 1$.

В частности, $\frac{1}{1 - x} = \sum_{k=0}^n x^k + o(x^n)$.

*Идея:* найти $f^{(k)}(0)$ и подставить в формулу Тейлора с остатком Пеано.
:::

::: {.theorem ref="thm:lec15:uniqueness" status="на лекции не доказывалось"}
Представление $f(x) = \sum_{k=0}^n a_k (x - x_0)^k + o((x - x_0)^n)$ единственно; при существовании $f^{(n)}(x_0)$ коэффициенты $a_k = \frac{f^{(k)}(x_0)}{k!}$.

*Идея:* наименьший ненулевой коэффициент разности, деление на $(x - x_0)^m$ и предел.
:::

# 16. Остаток Лагранжа и первообразная

::: {.theorem ref="thm:lec16:lagrange"}
Если $f$ $(n + 1)$ раз дифференцируема на интервале, содержащем $x_0$ и $x \ne x_0$, то
$$f(x) = T_n(x) + \frac{f^{(n+1)}(c)}{(n + 1)!}(x - x_0)^{n+1}$$
для некоторой точки $c$ строго между $x_0$ и $x$; при $n = 0$ — теорема Лагранжа.

*Идея:* $R = f - T_n$ и $g = (t - x_0)^{n+1}$ имеют нулевые производные до порядка $n$ в $x_0$; теорема Коши $n + 1$ раз:
$$\frac{R(x)}{g(x)} = \frac{R'(c_1)}{g'(c_1)} = \dots = \frac{f^{(n+1)}(c)}{(n + 1)!}.$$
:::

::: {.proposition ref="prop:lec16:bounds"}
В разложениях Маклорена:

1. для $e^x$ $|R_n(x)| \le \frac{e^{\max(x,\, 0)}}{(n + 1)!}|x|^{n+1}$;
2. для $\sin x$, $\cos x$ $|R_n(x)| \le \frac{|x|^{n+1}}{(n + 1)!}$;
3. для $\ln(1 + x)$ при $0 \le x \le 1$ $|R_n(x)| \le \frac{x^{n+1}}{n + 1}$.

*Идея:* форма Лагранжа и оценка $(n+1)$-й производной.
:::

::: {.corollary ref="cor:lec16:convergence"}
При $n \to \infty$:

- $T_n(x) \to e^x$, $\sin x$, $\cos x$ при любом $x$;
- $T_n(x) \to \ln(1 + x)$ при $0 \le x \le 1$.

В частности, $e = \lim\limits_{n \to \infty} \sum_{k=0}^n \frac{1}{k!}$.

*Идея:* $\frac{|x|^{n+1}}{(n + 1)!} \to 0$.
:::

::: {.lemma ref="lem:lec16:sign"}
Если $f(x) = f(x_0) + a(x - x_0)^m + o((x - x_0)^m)$, $a \ne 0$, то около $x_0$ знак $f(x) - f(x_0)$ равен знаку $a(x - x_0)^m$:

1. при четном $m$ — строгий минимум ($a > 0$) или максимум ($a < 0$);
2. при нечетном — экстремума нет.

*Идея:* $f(x) - f(x_0) = (x - x_0)^m(a + \alpha(x))$, $\alpha \to 0$.
:::

::: {.theorem ref="thm:lec16:extremum-second"}
$f'(x_0) = 0$, $f''(x_0) > 0$ ($< 0$) $\Rightarrow$ $x_0$ — точка строгого локального минимума (максимума).

*Идея:* формула Пеано с $n = 2$ и лемма о знаке.
:::

::: {.theorem ref="thm:lec16:extremum-higher"}
Если $f'(x_0) = \dots = f^{(n-1)}(x_0) = 0$, $f^{(n)}(x_0) \ne 0$, $n \ge 2$:

1. при четном $n$ — строгий минимум ($f^{(n)}(x_0) > 0$) или максимум ($< 0$);
2. при нечетном — экстремума нет.

*Идея:* формула Пеано порядка $n$ и лемма о знаке.
:::

::: {.corollary ref="cor:lec16:inflection"}
Если $n \ge 3$ нечетно, $f''(x_0) = \dots = f^{(n-1)}(x_0) = 0$, $f^{(n)}(x_0) \ne 0$, то $(x_0;\ f(x_0))$ — точка перегиба.

*Идея:* лемма о знаке для $f''$: она меняет знак в $x_0$.
:::

::: {.definition ref="def:lec16:antiderivative"}
**Первообразная** $f$ на интервале $I$ — дифференцируемая на $I$ функция $F$ с $F' = f$ на $I$.
:::

::: {.theorem ref="thm:lec16:general-form"}
Если $F$ — первообразная $f$ на интервале, то все первообразные — это $F + C$, $C \in \R$ (на объединении непересекающихся интервалов — своя постоянная на каждом).

*Идея:* производная разности равна нулю на промежутке.
:::

::: {.proposition ref="prop:lec16:no-jump"}
Если $F' = f$ на интервале $I$, $x_0 \in I$ и существует конечный односторонний предел $\lim_{x \to x_0 \pm 0} f(x)$, то он равен $f(x_0)$.

Функция с устранимым разрывом или скачком первообразной на интервале не имеет.

*Идея:* следствие о пределе производной.
:::

::: {.definition ref="def:lec16:indefinite"}
**Неопределенный интеграл** $\int f(x)\,dx$ — множество всех первообразных $f$ на интервале: $\int f(x)\,dx = F(x) + C$.
:::

::: {.proposition ref="prop:lec16:linearity"}
Пусть $f$ и $g$ имеют первообразные $F$ и $G$ на одном интервале $I$.

1. $\int(\alpha f + \beta g)\,dx = \alpha\int f\,dx + \beta\int g\,dx$ ($\alpha$, $\beta$ не равны нулю одновременно).
2. $\int f(kx + b)\,dx = \frac1k F(kx + b) + C$ при $k \ne 0$, на тех $x$, где $kx + b \in I$.

*Идея:* дифференцирование правой части.
:::

# 17. Методы интегрирования

::: {.theorem ref="thm:lec17:substitution"}
Если $F' = f$ на интервале $J$, $\varphi$ дифференцируема на интервале $I$ и $\varphi(I) \subseteq J$, то $\int f(\varphi(x))\varphi'(x)\,dx = F(\varphi(x)) + C$, то есть $\int f(\varphi)\,d\varphi = F(\varphi) + C$.

*Идея:* правило дифференцирования сложной функции.
:::

::: {.corollary ref="cor:lec17:log"}
$\int \frac{\varphi'(x)}{\varphi(x)}\,dx = \ln|\varphi(x)| + C$ на интервале, где $\varphi \ne 0$.

*Идея:* подстановка в $\int \frac{dt}{t}$; $\varphi$ сохраняет знак по теореме о промежуточном значении.
:::

::: {.theorem ref="thm:lec17:change"}
Если $\varphi$ непрерывна, строго монотонна и дифференцируема на интервале $J$, $\varphi' \ne 0$, $I = \varphi(J)$, $f$ определена на $I$ и $G' = f(\varphi(t))\varphi'(t)$ на $J$, то $\int f(x)\,dx = G(\varphi^{-1}(x)) + C$ на $I$.

*Идея:* $(G \circ \varphi^{-1})' = G'(t) \cdot \frac{1}{\varphi'(t)}$ по теоремам о сложной и обратной функции.
:::

::: {.proposition ref="prop:lec17:table"}
При $a > 0$, $A \ne 0$:

1. $\int \frac{dx}{x^2 + a^2} = \frac1a\operatorname{arctg}\frac xa + C$;
2. $\int \frac{dx}{x^2 - a^2} = \frac{1}{2a}\ln\left|\frac{x - a}{x + a}\right| + C$;
3. $\int \frac{dx}{\sqrt{a^2 - x^2}} = \arcsin\frac xa + C$;
4. $\int \frac{dx}{\sqrt{x^2 + A}} = \ln\left|x + \sqrt{x^2 + A}\right| + C$.

*Идея:* линейная замена, разложение $\frac{1}{x^2 - a^2}$ на две дроби, дифференцирование.
:::

::: {.theorem ref="thm:lec17:parts"}
Если $u$, $v$ дифференцируемы на интервале и $u'v$ имеет первообразную, то $\int u v'\,dx = uv - \int u'v\,dx$ ($\int u\,dv = uv - \int v\,du$).

*Идея:* $(uv)' = u'v + uv'$.
:::

# 18. Определенный интеграл Римана

::: {.definition ref="def:lec18:partition"}
**Разбиение** отрезка $[a;\ b]$ — набор точек $\tau = \{x_0, \dots, x_n\}$, $a = x_0 < x_1 < \dots < x_n = b$; $\Delta x_i = x_i - x_{i-1}$. **Диаметр** разбиения $d(\tau) = \max_i \Delta x_i$.
:::

::: {.definition ref="def:lec18:riemann-sum"}
**Разметка** разбиения $\tau$ — точки $\xi_i \in [x_{i-1};\ x_i]$, $i = 1, \dots, n$. **Интегральная сумма** $\sigma_\tau(f, \xi) = \sum_{i=1}^{n} f(\xi_i)\,\Delta x_i$.
:::

::: {.definition ref="def:lec18:cauchy-integral"}
**Определенный интеграл** (по Коши) — число $I = \int_a^b f(x)\,dx$ такое, что $\forall \varepsilon > 0\ \exists \delta > 0$: для любого разбиения с $d(\tau) < \delta$ и любой его разметки $|\sigma_\tau(f, \xi) - I| < \varepsilon$. Если оно существует, $f$ **интегрируема** на $[a;\ b]$: $f \in R[a;\ b]$.
:::

::: {.proposition ref="prop:lec18:unique"}
Определенный интеграл, если существует, единствен.

*Идея:* два значения $I_1 \ne I_2$ и одно размеченное разбиение с малым диаметром дают $|I_1 - I_2| < |I_1 - I_2|$.
:::

::: {.proposition ref="prop:lec18:finite-change"}
Если $f \in R[a;\ b]$, а $g$ отличается от $f$ в конечном числе точек, то $g \in R[a;\ b]$ и интегралы равны.

*Идея:* при $g = f$ доказывать нечего. Если $g \ne f$ ровно в $k \ge 1$ точках и $H$ — наибольшее значение $|g - f|$ в этих точках, то они задевают не больше $2k$ слагаемых, и $|\sigma_\tau(g, \xi) - \sigma_\tau(f, \xi)| \le 2kH\,d(\tau)$.
:::

::: {.definition ref="def:lec18:heine-integral"}
**Определенный интеграл по Гейне** — число $I$ такое, что $\sigma_{\tau_k}(f, \xi^{(k)}) \to I$ для любой последовательности размеченных разбиений с $d(\tau_k) \to 0$.
:::

::: {.theorem ref="thm:lec18:cauchy-heine"}
Определения интеграла по Коши и по Гейне равносильны.

*Идея:* как для предела функции; в сторону «Гейне $\Rightarrow$ Коши» от противного: при $\delta = \frac1k$ берутся «плохие» размеченные разбиения.
:::

::: {.corollary ref="cor:lec18:compute"}
Если $f \in R[a;\ b]$, интеграл равен пределу интегральных сумм по любой последовательности размеченных разбиений с $d(\tau_k) \to 0$, например $\int_a^b f(x)\,dx = \lim_{n \to \infty} \frac{b - a}{n}\sum_{k=1}^{n} f\left(a + k\frac{b - a}{n}\right)$.

*Идея:* определение по Гейне.
:::

::: {.corollary ref="cor:lec18:not-integrable"}
Если для двух последовательностей размеченных разбиений с $d(\tau_k) \to 0$ интегральные суммы стремятся к разным пределам (или для одной не имеют конечного предела), то $f \notin R[a;\ b]$.

*Идея:* определение по Гейне.
:::

::: {.theorem ref="thm:lec18:bounded"}
Интегрируемая на $[a;\ b]$ функция ограничена на $[a;\ b]$.

*Идея:* от противного: зафиксируем разбиение, для которого $|\sigma - I| < 1$ при любой разметке. На отрезке, где $|f|$ не ограничен, меняем одну точку разметки при фиксированных остальных; модуль суммы становится сколь угодно большим, что противоречит $|\sigma - I| < 1$.
:::

# 19. Суммы Дарбу, критерий Дарбу

::: {.definition ref="def:lec19:darboux-sums"}
**Суммы Дарбу** ограниченной на $[a;\ b]$ функции $f$ для разбиения $\tau$: нижняя $s_\tau = \sum_{i=1}^{n} m_i\,\Delta x_i$ и верхняя $S_\tau = \sum_{i=1}^{n} M_i\,\Delta x_i$, где
$$m_i = \inf_{[x_{i-1};\ x_i]} f, \qquad M_i = \sup_{[x_{i-1};\ x_i]} f.$$
Обозначения: $m = \inf_{[a;\ b]} f$, $M = \sup_{[a;\ b]} f$; **колебание** на отрезке $\omega_i = M_i - m_i$.
:::

::: {.proposition ref="prop:lec19:between"}
Для ограниченной $f$ и разбиения $\tau$:

1. $s_\tau \le \sigma_\tau(f, \xi) \le S_\tau$ для любой разметки $\xi$;
2. $s_\tau = \inf_\xi \sigma_\tau(f, \xi)$, $S_\tau = \sup_\xi \sigma_\tau(f, \xi)$.

*Идея:* $m_i \le f(\xi_i) \le M_i$; точки $\xi_i$ на разных отрезках выбираются независимо, и каждую можно взять с $f(\xi_i) > M_i - \frac{\varepsilon}{b - a}$.
:::

::: {.definition ref="def:lec19:refinement"}
**Измельчение** разбиения $\tau$ — разбиение $\tau' \supseteq \tau$, то есть $\tau$ с добавленными точками.
:::

::: {.lemma ref="lem:lec19:refinement"}
Пусть $f$ ограничена, а $\tau'$ получено из $\tau$ добавлением $p$ точек. Тогда
$$0 \le S_\tau - S_{\tau'} \le (M - m)\,p\,d(\tau), \qquad 0 \le s_{\tau'} - s_\tau \le (M - m)\,p\,d(\tau).$$

*Идея:* точки добавляются по одной; одна точка меняет одно слагаемое, точная грань по части отрезка не больше (для $\inf$ не меньше), чем по всему отрезку, и разность граней не больше $M - m$.
:::

::: {.corollary ref="cor:lec19:lower-upper"}
Для ограниченной $f$ и любых разбиений $\tau_1$, $\tau_2$: $s_{\tau_1} \le S_{\tau_2}$.

*Идея:* сравнить обе суммы с суммами общего измельчения $\tau_1 \cup \tau_2$.
:::

::: {.definition ref="def:lec19:darboux-integrals"}
**Нижний и верхний интегралы Дарбу** ограниченной функции: $I_* = \sup_\tau s_\tau$, $I^* = \inf_\tau S_\tau$.
:::

::: {.proposition ref="prop:lec19:order"}
Для ограниченной $f$ и любых разбиений $\tau_1$, $\tau_2$:
$$m(b - a) \le s_{\tau_1} \le I_* \le I^* \le S_{\tau_2} \le M(b - a).$$

*Идея:* крайние неравенства — сравнение с разбиением $\{a;\ b\}$: любое $\tau$ его измельчает; $I_* \le I^*$ — переход к точным граням в $s_{\tau_1} \le S_{\tau_2}$ сначала по $\tau_1$, потом по $\tau_2$.
:::

::: {.lemma ref="lem:lec19:darboux"}
Для ограниченной $f$: $S_\tau \to I^*$ и $s_\tau \to I_*$ при $d(\tau) \to 0$, то есть для любого $\varepsilon > 0$ найдется $\delta > 0$ такое, что при $d(\tau) < \delta$ выполнено $0 \le S_\tau - I^* < \varepsilon$ и $0 \le I_* - s_\tau < \varepsilon$.

*Идея:* взять разбиение $\tau^*$ с $S_{\tau^*} < I^* + \frac\varepsilon2$ и $p$ внутренними точками. Добавление этих точек к мелкому $\tau$ уменьшает верхнюю сумму меньше чем на $\frac\varepsilon2$ при $\delta = \frac{\varepsilon}{2(M - m)p}$ (если $(M - m)p = 0$, сумма не меняется вовсе и годится любое $\delta$), а результат измельчает $\tau^*$.
:::

::: {.theorem ref="thm:lec19:darboux-criterion"}
Ограниченная функция $f$ интегрируема на $[a;\ b]$ тогда и только тогда, когда $I_* = I^*$; тогда $\int_a^b f(x)\,dx = I_* = I^*$.

*Идея:* «$\Rightarrow$» — из $|\sigma - I| < \varepsilon$ для всех разметок и утверждения о точных гранях сумм получаем $I - \varepsilon \le s_\tau \le I_* \le I^* \le S_\tau \le I + \varepsilon$. «$\Leftarrow$» — по лемме Дарбу при малом диаметре обе суммы Дарбу близки к $I$, а интегральные суммы лежат между ними.
:::

::: {.corollary ref="cor:lec19:oscillation"}
Для ограниченной $f$ равносильны:

1. $f \in R[a;\ b]$;
2. $S_\tau - s_\tau = \sum_{i=1}^{n} \omega_i\,\Delta x_i \to 0$ при $d(\tau) \to 0$;
3. для любого $\varepsilon > 0$ существует разбиение $\tau$ с $S_\tau - s_\tau < \varepsilon$.

*Идея:* 3 $\Rightarrow$ 1 — из $0 \le I^* - I_* \le S_\tau - s_\tau$ для любого $\tau$; 1 $\Rightarrow$ 2 — критерий и лемма Дарбу.
:::

# 20. Равномерная непрерывность, критерий Лебега

::: {.definition ref="def:lec20:uniform"}
**Равномерная непрерывность** функции $f$ на множестве $E$ — свойство
$$\forall \varepsilon > 0\ \exists \delta > 0\ \forall x_1, x_2 \in E\colon\ |x_1 - x_2| < \delta \ \Rightarrow\ |f(x_1) - f(x_2)| < \varepsilon.$$
В отличие от непрерывности в каждой точке $E$, здесь $\delta$ зависит только от $\varepsilon$ и годится для всех пар точек сразу.
:::

::: {.proposition ref="prop:lec20:sequences"}
Функция $f$ равномерно непрерывна на $E$ тогда и только тогда, когда для любых последовательностей $(x_n)$, $(y_n)$ точек $E$ с $x_n - y_n \to 0$ выполнено $f(x_n) - f(y_n) \to 0$.

*Идея:* «$\Rightarrow$» — по определению с $\delta$ для данного $\varepsilon$; «$\Leftarrow$» — от противного: отрицание определения при $\delta = \frac1n$ дает пары точек с $|x_n - y_n| < \frac1n$ и $|f(x_n) - f(y_n)| \ge \varepsilon_0$.
:::

::: {.proposition ref="prop:lec20:lipschitz"}
Если существует $L \ge 0$, для которого $|f(x_1) - f(x_2)| \le L|x_1 - x_2|$ при всех $x_1, x_2 \in E$ (условие Липшица), то $f$ равномерно непрерывна на $E$. В частности, это так, если $f$ дифференцируема на промежутке и $|f'| \le L$ на нём.

*Идея:* при $L > 0$ годится $\delta = \frac\varepsilon L$, при $L = 0$ функция постоянна; оценка через производную — следствие теоремы Лагранжа.
:::

::: {.theorem ref="thm:lec20:cantor"}
Функция, непрерывная на отрезке $[a;\ b]$, равномерно непрерывна на $[a;\ b]$.

*Идея:* от противного берем точки $x_n, y_n$ с $|x_n - y_n| < \frac1n$ и $|f(x_n) - f(y_n)| \ge \varepsilon_0$; по теореме Больцано–Вейерштрасса $x_{n_k} \to c \in [a;\ b]$, тогда и $y_{n_k} \to c$, и по непрерывности в $c$ разность значений стремится к нулю.
:::

::: {.corollary ref="cor:lec20:interval"}
Если $f$ непрерывна на $(a;\ b)$ и существуют конечные пределы $f(a + 0)$, $f(b - 0)$, то $f$ равномерно непрерывна на $(a;\ b)$.

*Идея:* доопределить $f$ в концах этими пределами и применить теорему Кантора к отрезку.
:::

::: {.theorem ref="thm:lec20:continuous"}
Функция, непрерывная на отрезке $[a;\ b]$, интегрируема на нём.

*Идея:* по теореме Кантора есть $\delta$, при котором колебание на любом отрезке длины меньше $\delta$ меньше $\frac{\varepsilon}{b - a}$; тогда при $d(\tau) < \delta$ разность $S_\tau - s_\tau < \varepsilon$.
:::

::: {.theorem ref="thm:lec20:monotone"}
Функция, монотонная на отрезке $[a;\ b]$, интегрируема на нём.

*Идея:* колебание на отрезке разбиения равно модулю приращения функции, поэтому $S_\tau - s_\tau \le d(\tau)\,|f(b) - f(a)|$.
:::

::: {.proposition ref="prop:lec20:finitely-many"}
Ограниченная на $[a;\ b]$ функция, непрерывная во всех точках отрезка, кроме конечного числа, интегрируема на $[a;\ b]$.

*Идея:* точки разрыва заключить в короткие отрезки, где вклад в $S_\tau - s_\tau$ не больше $(M - m)$, умноженного на их суммарную длину; на остальных отрезках функция непрерывна и интегрируема.
:::

::: {.definition ref="def:lec20:null-set"}
**Множество меры нуль** — множество $E \subseteq \R$, которое для любого $\varepsilon > 0$ можно покрыть конечным набором или последовательностью интервалов $(a_k;\ b_k)$ с суммой длин, не превосходящей $\varepsilon$ (для последовательности — каждая сумма первых $n$ длин).
:::

::: {.definition ref="def:lec20:countable"}
**Счетное множество** — бесконечное множество, элементы которого можно занумеровать натуральными числами: $E = \{p_1, p_2, \dots\}$.
:::

::: {.proposition ref="prop:lec20:countable"}
Любое счетное множество, в частности $\Q$, имеет меру нуль.

*Идея:* точку $p_k$ накрыть интервалом длины $\frac{\varepsilon}{2^k}$; сумма первых $n$ длин равна $\varepsilon\left(1 - \frac{1}{2^n}\right)$.
:::

::: {.proposition ref="prop:lec20:null-properties"}
Подмножество множества меры нуль и объединение двух множеств меры нуль имеют меру нуль.

*Идея:* для объединения взять покрытия обоих множеств с суммами длин по $\frac\varepsilon2$ и чередовать их интервалы.
:::

::: {.theorem ref="thm:lec20:lebesgue" status="без доказательства"}
Функция интегрируема на $[a;\ b]$ тогда и только тогда, когда она ограничена на $[a;\ b]$ и множество её точек разрыва на $[a;\ b]$ имеет меру нуль.
:::

# 21. Свойства интеграла, формула Ньютона–Лейбница

::: {.definition ref="def:lec21:oriented"}
**Интеграл с совпадающими или переставленными пределами:** $\int_a^a f(x)\,dx = 0$ и $\int_a^b f(x)\,dx = -\int_b^a f(x)\,dx$ при $a > b$.
:::

::: {.proposition ref="prop:lec21:linearity"}
Если $f, g \in R[a;\ b]$ и $\alpha, \beta \in \R$, то $\alpha f + \beta g \in R[a;\ b]$ и
$$\int_a^b (\alpha f + \beta g)\,dx = \alpha\int_a^b f\,dx + \beta\int_a^b g\,dx.$$

*Идея:* $\sigma_\tau(\alpha f + \beta g, \xi) = \alpha\,\sigma_\tau(f, \xi) + \beta\,\sigma_\tau(g, \xi)$, дальше определение Коши.
:::

::: {.lemma ref="lem:lec21:oscillation"}
Для ограниченной на отрезке $\Delta$ функции $\sup_\Delta f - \inf_\Delta f = \sup_{x, y \in \Delta} |f(x) - f(y)|$.

*Идея:* $|f(x) - f(y)| \le M - m$, и точки, где $f$ близка к $M$ и к $m$, дают разность, близкую к $M - m$.
:::

::: {.proposition ref="prop:lec21:product"}
Если $f, g \in R[a;\ b]$, то $|f| \in R[a;\ b]$ и $fg \in R[a;\ b]$.

*Идея:* при $|f|, |g| \le K$ колебания оцениваются так: $\omega_i(|f|) \le \omega_i(f)$ и $\omega_i(fg) \le K\bigl(\omega_i(f) + \omega_i(g)\bigr)$; затем критерий через $S_\tau - s_\tau$.
:::

::: {.proposition ref="prop:lec21:subsegment"}
Если $f \in R[a;\ b]$ и $[c;\ d] \subseteq [a;\ b]$, то $f \in R[c;\ d]$.

*Идея:* добавить $c$ и $d$ к разбиению с малой разностью $S_\tau - s_\tau$; часть суммы $\sum \omega_i\,\Delta x_i$ по отрезкам внутри $[c;\ d]$ тоже мала.
:::

::: {.theorem ref="thm:lec21:additivity"}
Пусть $a < c < b$. Тогда $f \in R[a;\ b]$ в том и только в том случае, когда $f \in R[a;\ c]$ и $f \in R[c;\ b]$, и при этом
$$\int_a^b f\,dx = \int_a^c f\,dx + \int_c^b f\,dx.$$

*Идея:* хорошие разбиения половин склеиваются в хорошее разбиение отрезка; равенство — переход к пределу в суммах по разбиениям, содержащим точку $c$.
:::

::: {.corollary ref="cor:lec21:any-order"}
Если $f$ интегрируема на отрезке, содержащем точки $a$, $b$, $c$, то $\int_a^b f = \int_a^c f + \int_c^b f$ при любом их порядке.
:::

::: {.proposition ref="prop:lec21:estimates"}
Пусть $a < b$ и $f, g \in R[a;\ b]$.

1. Если $f \ge 0$, то $\int_a^b f\,dx \ge 0$.
2. Если $f \le g$, то $\int_a^b f\,dx \le \int_a^b g\,dx$.
3. Если $m \le f \le M$, то $m(b - a) \le \int_a^b f\,dx \le M(b - a)$.
4. $\left|\int_a^b f\,dx\right| \le \int_a^b |f|\,dx$.
:::

::: {.proposition ref="prop:lec21:strict"}
Пусть $a < b$. Если $f$ непрерывна и неотрицательна на $[a;\ b]$ и $f(x_0) > 0$ хотя бы в одной точке, то $\int_a^b f\,dx > 0$.

*Идея:* по непрерывности $f > \frac{f(x_0)}{2}$ на отрезке положительной длины около $x_0$.
:::

::: {.theorem ref="thm:lec21:mean-value"}
Если $a < b$ и $f$ непрерывна на $[a;\ b]$, то $\int_a^b f\,dx = f(c)(b - a)$ для некоторого $c \in [a;\ b]$. Число $\frac{1}{b - a}\int_a^b f\,dx$ — среднее значение $f$ на $[a;\ b]$.

*Идея:* среднее значение лежит между наименьшим и наибольшим значениями $f$, дальше теорема о промежуточном значении.
:::

::: {.proposition ref="prop:lec21:weighted-mean"}
Если $f$ непрерывна на $[a;\ b]$, $g \in R[a;\ b]$ и $g \ge 0$, то $\int_a^b fg\,dx = f(c)\int_a^b g\,dx$ для некоторого $c \in [a;\ b]$.

*Идея:* из $m \le f \le M$ и $g \ge 0$ следует $m\int_a^b g \le \int_a^b fg \le M\int_a^b g$; если $\int_a^b g > 0$, отношение $\frac{\int_a^b fg}{\int_a^b g}$ — промежуточное значение $f$.
:::

::: {.definition ref="def:lec21:upper-limit"}
**Интеграл с переменным верхним пределом** функции $f \in R[a;\ b]$ — функция $\Phi(x) = \int_a^x f(t)\,dt$, $x \in [a;\ b]$.
:::

::: {.theorem ref="thm:lec21:continuity"}
Если $f \in R[a;\ b]$ и $|f| \le K$, то $|\Phi(y) - \Phi(x)| \le K|y - x|$; в частности, $\Phi$ непрерывна на $[a;\ b]$.

*Идея:* $\Phi(y) - \Phi(x) = \int_x^y f(t)\,dt$, а модуль интеграла не больше $K|y - x|$.
:::

::: {.theorem ref="thm:lec21:barrow"}
Если $f \in R[a;\ b]$ непрерывна в точке $x_0$, то $\Phi'(x_0) = f(x_0)$ (в концах отрезка — односторонняя производная).

*Идея:* $\frac{\Phi(x_0 + h) - \Phi(x_0)}{h} - f(x_0) = \frac1h\int_{x_0}^{x_0 + h} \bigl(f(t) - f(x_0)\bigr)\,dt$, а около $x_0$ подынтегральная функция по модулю меньше $\varepsilon$.
:::

::: {.corollary ref="cor:lec21:antiderivative"}
У функции, непрерывной на интервале $I$, есть первообразная: $F(x) = \int_{x_0}^x f(t)\,dt$ при любом $x_0 \in I$.

*Идея:* около каждой точки $x \in I$ взять отрезок внутри $I$; на нём $f$ интегрируема, и по теореме о производной интеграла по верхнему пределу $F'(x) = f(x)$.
:::

::: {.theorem ref="thm:lec21:newton-leibniz"}
Если $f$ непрерывна на $[a;\ b]$, а $F$ непрерывна на $[a;\ b]$ и $F' = f$ на $(a;\ b)$, то
$$\int_a^b f(x)\,dx = F(x)\big|_a^b = F(b) - F(a).$$

*Идея:* $\Phi$ и $F$ — первообразные $f$ на $(a;\ b)$, поэтому $\Phi = F + C$; из $\Phi(a) = 0$ получаем $C = -F(a)$.
:::

::: {.proposition ref="prop:lec21:newton-leibniz-integrable"}
Та же формула верна для любой $f \in R[a;\ b]$, если $F$ непрерывна на $[a;\ b]$, дифференцируема на $(a;\ b)$ и $F' = f$ там.

*Идея:* по теореме Лагранжа $F(b) - F(a) = \sum f(\xi_i)\,\Delta x_i$ для каждого разбиения, то есть это интегральная сумма.
:::

::: {.corollary ref="cor:lec21:variable-limits"}
Пусть $f$ непрерывна на интервале $I$, функции $\varphi$ и $\psi$ дифференцируемы в точке $x$ и их значения около $x$ лежат в $I$. Тогда
$$\left(\int_{\psi(x)}^{\varphi(x)} f(t)\,dt\right)' = f\bigl(\varphi(x)\bigr)\,\varphi'(x) - f\bigl(\psi(x)\bigr)\,\psi'(x).$$

*Идея:* $\int_{\psi(x)}^{\varphi(x)} f(t)\,dt = F(\varphi(x)) - F(\psi(x))$ для первообразной $F(y) = \int_{x_0}^{y} f(t)\,dt$, дальше цепное правило.
:::

# 22. Замена, по частям, несобственные интегралы

::: {.theorem ref="thm:lec22:change"}
Пусть $f$ непрерывна на отрезке $\Delta$, функция $\varphi$ непрерывно дифференцируема на $[p;\ q]$ (производная существует и непрерывна на отрезке) и $\varphi(t) \in \Delta$ при всех $t \in [p;\ q]$. Тогда
$$\int_{\varphi(p)}^{\varphi(q)} f(x)\,dx = \int_p^q f\bigl(\varphi(t)\bigr)\,\varphi'(t)\,dt.$$

*Идея:* для первообразной $F$ функции $f$ функция $F \circ \varphi$ — первообразная правой подынтегральной функции, и обе части равны $F(\varphi(q)) - F(\varphi(p))$. Чтобы $F$ была определена на всей прямой, $f$ продолжают за $\Delta$ постоянными.
:::

::: {.corollary ref="cor:lec22:symmetry"}
Пусть $a > 0$ и $f$ непрерывна на $[-a;\ a]$.

1. Если $f$ нечетна, то $\int_{-a}^{a} f(x)\,dx = 0$.
2. Если $f$ четна, то $\int_{-a}^{a} f(x)\,dx = 2\int_0^a f(x)\,dx$.

*Идея:* замена $x = -t$ в интеграле по $[-a;\ 0]$.
:::

::: {.theorem ref="thm:lec22:parts"}
Если $u$ и $v$ непрерывно дифференцируемы на $[a;\ b]$, то
$$\int_a^b u\,v'\,dx = u\,v\big|_a^b - \int_a^b u'\,v\,dx.$$

*Идея:* формула Ньютона–Лейбница для $(uv)' = u'v + uv'$ и линейность.
:::

::: {.theorem ref="thm:lec22:taylor-integral"}
Если $f^{(n+1)}$ существует и непрерывна на интервале $I$ и $x_0, x \in I$, то
$$f(x) = \sum_{k=0}^{n} \frac{f^{(k)}(x_0)}{k!}(x - x_0)^k + \frac{1}{n!}\int_{x_0}^{x} (x - t)^n\,f^{(n+1)}(t)\,dt.$$

*Идея:* индукция по $n$; база — формула Ньютона–Лейбница, переход — интегрирование остатка по частям с $dv = (x - t)^n\,dt$, внеинтегральный член дает следующее слагаемое многочлена Тейлора.
:::

::: {.corollary ref="cor:lec22:lagrange"}
В тех же условиях $R_n(x) = \frac{f^{(n+1)}(c)}{(n + 1)!}(x - x_0)^{n+1}$ для некоторой точки $c$ отрезка с концами $x_0$ и $x$.

*Идея:* теорема о среднем с весом $(x - t)^n$, который не меняет знака между $x_0$ и $x$.
:::

::: {.definition ref="def:lec22:improper"}
**Несобственный интеграл** функции $f$, интегрируемой на каждом $[a;\ p]$, $a < p < b \le +\infty$: $\int_a^b f(x)\,dx = \lim\limits_{p \to b - 0} \int_a^p f(x)\,dx$ (при $b = +\infty$ — при $p \to +\infty$). Если предел конечен, интеграл *сходится*, иначе *расходится*. Для особой точки слева так же: $\int_a^b f = \lim\limits_{p \to a + 0} \int_p^b f$. Конец, в котором берется предел, называют **особой точкой** интеграла.
:::

::: {.proposition ref="prop:lec22:consistent"}
Если $f \in R[a;\ b]$, то $\lim\limits_{p \to b - 0} \int_a^p f(x)\,dx = \int_a^b f(x)\,dx$; так же для левого конца.

*Идея:* интеграл с переменным верхним пределом непрерывен.
:::

::: {.proposition ref="prop:lec22:power"}
1. $\int_1^{+\infty} \frac{dx}{x^\alpha}$ сходится при $\alpha > 1$ (и равен $\frac{1}{\alpha - 1}$) и расходится при $\alpha \le 1$.
2. $\int_0^1 \frac{dx}{x^\alpha}$ сходится при $\alpha < 1$ (и равен $\frac{1}{1 - \alpha}$) и расходится при $\alpha \ge 1$.

*Идея:* при $\alpha \ne 1$ первообразная $\frac{x^{1 - \alpha}}{1 - \alpha}$, при $\alpha = 1$ — $\ln x$; смотрим на их пределы.
:::

::: {.definition ref="def:lec22:several"}
**Интеграл с несколькими особыми точками.** Если на промежутке с концами $a$ и $b$ конечное число особых точек и $f$ интегрируема на каждом отрезке без них, промежуток делят на части, у каждой из которых ровно одна особая точка и она — конец части. Интеграл сходится, если сходятся интегралы по всем частям; значение — их сумма, от выбора точек деления оно не зависит. Частые случаи:

- особые точки — оба конца: сходятся $\int_a^c f$ и $\int_c^b f$ для некоторой $c \in (a;\ b)$;
- единственная особая точка $c$ внутри отрезка $[a;\ b]$: сходятся $\int_a^c f$ и $\int_c^b f$.
:::

::: {.proposition ref="prop:lec22:properties"}
Пусть $f$ и $g$ интегрируемы на каждом $[a;\ p] \subset [a;\ b)$.

1. Если $\int_a^b f$ и $\int_a^b g$ сходятся, то сходится $\int_a^b (\alpha f + \beta g) = \alpha\int_a^b f + \beta\int_a^b g$.
2. При $c \in (a;\ b)$ интегралы $\int_a^b f$ и $\int_c^b f$ сходятся одновременно, и в случае сходимости $\int_a^b f = \int_a^c f + \int_c^b f$.
3. Если $f$ непрерывна на $[a;\ b)$ и $F$ — её первообразная, то $\int_a^b f$ сходится тогда и только тогда, когда существует конечный предел $F(b - 0)$, и тогда $\int_a^b f(x)\,dx = F(b - 0) - F(a)$.

*Идея:* перейти к пределу при $p \to b - 0$ в линейности, аддитивности и формуле Ньютона–Лейбница на $[a;\ p]$.
:::
