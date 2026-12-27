---
course: discrete
title: "Теория: дискретная математика"
---

# Соглашения курса

- $0 \in \N$: $\N = \{0, 1, 2, \dots\}$, положительные натуральные — $\N_+$; база индукции — $\varphi(0)$.
- Скобки в $A \to B \to C$ и $A \wedge B \vee C$ не опускаются.
- Предметная область квантора непуста.
- В теории чисел «число» — целое; сравнения по модулю $m$ рассматриваются при $m > 1$.
- Остаток неотрицателен: остаток от деления на $b$ лежит в $\{0, \dots, |b| - 1\}$, а ответ «найдите остаток» — число от $0$ до $m - 1$. В выкладках со сравнениями отрицательные представители законны и часто удобнее: $49 \equiv -1 \pmod{10}$, поэтому $49^k \equiv (-1)^k$; окончательный ответ приводится к остатку: $-1 \equiv 9$.
- $\deg(p, n)$ — показатель простого $p$ в разложении $n$.
- НОД и НОК — натуральные числа: $\gcd(0, 0) = 0$, $\operatorname{lcm}(0, a) = 0$; в формулах $\gcd$, $\operatorname{lcm}$.
- $\varphi(m)$ считает взаимно простые с $m$ числа среди $0, 1, \dots, m - 1$; $a^{-1}$ и $a^{-k} = (a^{-1})^k$ по модулю $m$ — числа из $\{0, \dots, m - 1\}$, а не дроби.
- Решение сравнения $ax \equiv c \pmod m$ — число из $\{0, \dots, m - 1\}$, решение системы с одним неизвестным — число из $\{0, \dots, \mu - 1\}$, с несколькими — кортеж таких чисел; $\mu$ — НОК модулей.
- Композиция отношений читается справа налево: в $Q \circ P$ первым действует $P$.
- Последовательности нумеруются с нуля, $\vec a = (a_0, a_1, \dots)$, и частичная сумма $\Sigma a_n = a_0 + \dots + a_{n-1}$ не включает $a_n$; в произведении операторов $FG$ первым действует $G$.
- Функция $f\colon A \to B$ отождествляется со своим графиком $f \subseteq A \times B$; сюръективность понимается «для $B$». Для отношения $R \subseteq A \times B$ «тотально» значит «тотально для $A$», «сюръективно» — «сюръективно для $B$».
- Жирное $\mathbf{n}$ — множество $\{0, 1, \dots, n - 1\}$, обычное $n$ — число; $\mathbf{2}^X$ — функции из $X$ в $\{0, 1\}$. Мощность $|A|$ определена только для конечных множеств.
- Биномиальный коэффициент — $C_n^k$ ($n$ внизу), не $\binom{n}{k}$.
- Отрицательная убывающая степень $x^{(-m)} = \frac{1}{x (x + 1) \cdots (x + m - 1)}$: множители в знаменателе возрастают, начиная с $x$.
- Порядок по умолчанию строгий; в парах $(<, \le)$, $(\subsetneq, \subseteq)$ первый символ — строгий порядок.
- Длина цепи (антицепи) — число её элементов.
- Графы конечны и непусты; длина пути — число ребер.

# 1. Высказывания и связки

::: {.definition ref="def:lec01:statement"}
**Высказывание** — модель повествовательного предложения, которая либо истинна, либо ложна, но не то и другое одновременно.
:::

::: {.definition ref="def:lec01:truth-value"}
**Значение истинности** $[A]$: $[A] = 1$, если $A$ истинно, и $[A] = 0$, если ложно.
:::

::: {.definition ref="def:lec01:connective"}
**Связка** $F$: $[F(A_1, \dots, A_n)] = f([A_1], \dots, [A_n])$ для некоторой функции $f$ — значение целого зависит только от значений частей.
:::

::: {.definition ref="def:lec01:atom"}
**Атом** — высказывание, которое нельзя разумно разбить на более простые связками.
:::

::: {.definition ref="def:lec01:connectives"}
**Связки** $\neg A$, $A \wedge B$, $A \vee B$, $A \to B$, $A \leftrightarrow B$ заданы таблицей истинности:

- $A \to B$ ложна только при $[A] = 1$, $[B] = 0$;
- $A \leftrightarrow B$ истинна при $[A] = [B]$.
:::

::: {.proposition ref="prop:lec01:arith"}
- $[A \wedge B] = \min = [A][B]$;
- $[A \vee B] = \max$;
- $[\neg A] = 1 - [A]$;
- $[A \to B] = 1 \iff [A] \le [B]$;
- $[A \leftrightarrow B] = 1 \iff [A] = [B]$.

*Идея:* проверка по четырем строкам таблицы.
:::

::: {.definition ref="def:lec01:formula"}
**Формула** $F(A_1, \dots, A_n)$ — одно из $A_i$ или составное высказывание, построенное из них связками; не каждый $A_i$ обязан входить.

Приоритет: $\neg$, затем $\wedge, \vee$, затем $\to$; $X \wedge Y \wedge Z = (X \wedge Y) \wedge Z$.
:::

::: {.definition ref="def:lec01:equivalence"}
**Эквивалентность** формул: $F \equiv G$, если $[F] = [G]$ при всех значениях атомов.
:::

::: {.proposition ref="prop:lec01:laws"}
1. Коммутативность $\wedge$, $\vee$.
2. Ассоциативность $\wedge$, $\vee$.
3. $\neg\neg A \equiv A$.
4. $A \to B \equiv \neg A \vee B$.
5. $\neg(A \to B) \equiv A \wedge \neg B$.
6. Контрапозиция $A \to B \equiv \neg B \to \neg A$.
7. Законы де Моргана.
8. $A \leftrightarrow B \equiv (A \to B) \wedge (B \to A)$.

*Идея:* сравнить случаи ложности (истинности) обеих частей.
:::

::: {.definition ref="def:lec01:tautology"}
**Тавтология** — формула, истинная при всех значениях атомов.
:::

::: {.definition ref="def:lec01:satisfiable"}
**Выполнимая формула** — истинная хотя бы при одном наборе значений атомов.
:::

::: {.proposition ref="prop:lec01:taut-sat"}
1. $F$ выполнима $\iff$ $\neg F$ не тавтология.
2. $F$ — тавтология $\iff$ $\neg F$ невыполнима.
3. $F$ — тавтология $\iff$ $F \equiv T$ для тавтологии $T$.
4. $F \equiv G \iff F \leftrightarrow G$ — тавтология.

*Идея:* отрицание меняет «при всех наборах» на «при некотором наборе».
:::

# 2. Рассуждения, предикаты и кванторы

::: {.definition ref="def:lec02:valid"}
**Корректное рассуждение**: рассуждение «$A_1, \dots, A_n$; следовательно, $C$» корректно, если не бывает истинных посылок при ложном выводе.
:::

::: {.proposition ref="prop:lec02:valid-taut"}
Если $(A_1 \wedge \ldots \wedge A_n) \to C$ — тавтология, рассуждение корректно; обратное неверно (опровергающий набор значений может не реализовываться ни в какой ситуации).

*Идея:* при истинных посылках истинная импликация дает истинный вывод.
:::

::: {.definition ref="def:lec02:predicate"}
**$n$-местный предикат** — выражение с переменными $x_1, \dots, x_n$, которое становится высказыванием после подстановки подходящих объектов вместо всех переменных; высказывание — нульместный предикат.
:::

::: {.definition ref="def:lec02:domain"}
**Предметная область переменной** — совокупность объектов, которые разрешено подставлять вместо неё.
:::

::: {.definition ref="def:lec02:quantifiers"}
**Кванторы**:

- $\exists x\, A(x)$ истинно, если $A(a)$ истинно хотя бы для одного объекта $a$ области;
- $\forall x\, A(x)$ — если для каждого.
:::

::: {.definition ref="def:lec02:bound"}
**Область действия квантора** — часть формулы, к которой он применен.

Вхождение переменной **связано**, если оно в области действия квантора по ней, иначе **свободно**; формула без свободных переменных — высказывание. Квантор связывает сильнее бинарных связок.
:::

::: {.proposition ref="prop:lec02:quant-neg"}
- $\exists x\, A \equiv \neg\forall x\, \neg A$, $\forall x\, A \equiv \neg\exists x\, \neg A$;
- $\neg\forall x\, A \equiv \exists x\, \neg A$, $\neg\exists x\, A \equiv \forall x\, \neg A$.

*Идея:* на конечной области это законы де Моргана для «длинных» $\wedge$ и $\vee$.
:::

::: {.definition ref="def:lec02:unique"}
**«Существует единственный»**: $\exists x\, (A(x) \wedge \forall y\, (A(y) \to y = x))$, сокращение $\exists ! x\, A(x)$.
:::

::: {.proposition ref="prop:lec02:order"}
$\exists y\, \forall x\, A(x, y)$ влечет $\forall x\, \exists y\, A(x, y)$; обратное неверно.

*Идея:* один свидетель $y_0$ годится для всех $x$; контрпример к обратному — $\forall x\, \exists y\, (y > x)$ в $\N$.
:::

# 3. Пустая истина и принцип индукции

::: {.definition ref="def:lec03:vacuous"}
**Пустая истина** — $\forall x\, (A(x) \to B(x))$, истинное потому, что $A(x)$ ложно для всех $x$.
:::

::: {.axiom ref="ax:lec03:induction"}
ПМИ:
$$\varphi(0) \wedge \forall n \in \N\, (\varphi(n) \to \varphi(n + 1)) \to \forall n \in \N\ \varphi(n).$$

Для множеств: если $X \subseteq \N$, $0 \in X$ и $n \in X \Rightarrow n + 1 \in X$ при всех $n$, то $X = \N$.
:::

::: {.proposition ref="prop:lec03:shifted"}
Если $\varphi(n_0)$ и $\varphi(n) \to \varphi(n + 1)$ при всех $n \ge n_0$, то $\varphi(n)$ при всех $n \ge n_0$.

*Идея:* ПМИ для $\psi(n) := (n \ge n_0 \to \varphi(n))$; при $n < n_0$ — пустая истина.
:::

# 4. Сильная индукция и принцип наименьшего числа

::: {.definition ref="def:lec04:progressive"}
**Прогрессивное** множество: $X \subseteq \N$ прогрессивно, $\mathrm{Prog}(X)$, если $\forall n\, \bigl(\forall m < n\ (m \in X) \to n \in X\bigr)$.
:::

::: {.proposition ref="prop:lec04:strong"}
ПСИ: всякое прогрессивное $X \subseteq \N$ равно $\N$.
:::

::: {.lemma ref="lem:lec04:prog-zero"}
Если $\mathrm{Prog}(X)$, то $0 \in X$.

*Идея:* при $n = 0$ посылка $\forall m < 0\ (m \in X)$ — пустая истина.
:::

::: {.proposition ref="prop:lec04:lnp"}
ПНЧ: всякое непустое $X \subseteq \N$ имеет наименьший элемент $\min X$. Для $\Z$ и для $\{x \in \Q \mid x > 0\}$ неверно.
:::

# 5. Равносильность принципов индукции

::: {.theorem ref="thm:lec05:equiv"}
ПСИ, ПНЧ и ПМИ равносильны.

*Идея:* доказательство по кругу:

- ПСИ $\Rightarrow$ ПНЧ — если у $X$ нет минимума, то $\overline{X}$ прогрессивно;
- ПНЧ $\Rightarrow$ ПМИ — $n = \min \overline{X} = m + 1$ с $m \in X$;
- ПМИ $\Rightarrow$ ПСИ — индукция для $Y = \{n \mid \forall m < n\ (m \in X)\}$.
:::

# 6. Делимость и сравнения

::: {.definition ref="def:lec06:divides"}
**Делимость**: $a \mid b \iff \exists k \in \Z\ b = ak$; делитель, кратное.

$0 \mid 0$ верно. Если $a \mid b$ и $b \ne 0$, то $|a| \le |b|$, поэтому у ненулевого числа конечно много делителей.
:::

::: {.lemma ref="lem:lec06:basic"}
1. $a \mid 0$;
2. $1 \mid a$;
3. $0 \mid a \Rightarrow a = 0$;
4. $a \mid 1 \Rightarrow a = \pm 1$.

*Идея:* последнее — из $1 = |a| \cdot |k| \ge |a| \ge 1$.
:::

::: {.lemma ref="lem:lec06:order"}
1. $a \mid a$;
2. $a \mid b \wedge b \mid c \Rightarrow a \mid c$;
3. $a \mid b \wedge b \mid a \Rightarrow a = \pm b$.

*Идея:* в третьем $a = a k_1 k_2$, случаи $a = 0$ и $k_1 k_2 = 1$.
:::

::: {.lemma ref="lem:lec06:sum"}
$a \mid b \wedge a \mid c \Rightarrow a \mid b \pm c$.
:::

::: {.corollary ref="cor:lec06:sum"}
Если $a \mid b$ и $a \mid b + c$ (или $a \mid b - c$), то $a \mid c$.
:::

::: {.theorem ref="thm:lec06:division-nat"}
Для $a, b \in \N$, $b \ne 0$, существует единственная пара $(q, r) \in \N^2$ с $a = bq + r$, $0 \le r < b$.

*Идея:* $q + 1 = \min\{s \in \N \mid a < bs\}$ по ПНЧ; единственность — если $q' > q$, то $r - r' = b(q' - q) \ge b$, а $r < b$.
:::

::: {.definition ref="def:lec06:quotient"}
**Деление с остатком**: $q$ — неполное частное, $r$ — остаток от деления $a$ на $b$.

Если $x > 0$ дает остаток $r > 0$ при делении на $m$, то остаток $-x$ равен $m - r$ (при $r = 0$ — тоже $0$): остаток отрицательного числа по модулю $10$ не всегда совпадает с его последней цифрой.
:::

::: {.corollary ref="cor:lec06:division"}
Для $a$ и $b \ne 0$ существует единственная пара $(q, r) \in \Z \times \N$ с $a = bq + r$, $0 \le r < |b|$.

*Идея:* делим $|a|$ на $|b|$: $|a| = |b|q' + r'$.

- При $a < 0$, $r' > 0$ берем частное $-q' - 1$ и остаток $|b| - r'$, при $a < 0$, $r' = 0$ — частное $-q'$.
- При $b < 0$ у частного, найденного для $|b|$, меняем знак.
- Единственность: из $bq_1 + r_1 = bq_2 + r_2$ следует $|b| \cdot |q_1 - q_2| = |r_1 - r_2| < |b|$, то есть $q_1 = q_2$.
:::

::: {.definition ref="def:lec06:congruence"}
**Сравнимость по модулю**. При $m > 1$: $a \equiv b \pmod m \iff m \mid a - b$.

Если $a \equiv b \pmod m$, $n \mid m$ и $n > 1$, то $a \equiv b \pmod n$.
:::

::: {.lemma ref="lem:lec06:same-rem"}
$a \equiv b \pmod m$ тогда и только тогда, когда остатки от деления $a$ и $b$ на $m$ равны.

*Идея:* $m \mid r - r'$ и $|r - r'| < m$.
:::

::: {.corollary ref="cor:lec06:distinct"}
Числа $0, 1, \dots, m - 1$ попарно несравнимы по модулю $m$.
:::

::: {.corollary ref="cor:lec06:to-rem"}
$a \equiv r \pmod m$, где $r$ — остаток от деления $a$ на $m$.
:::

::: {.corollary ref="cor:lec06:equivalence"}
Сравнимость по модулю $m$ рефлексивна, симметрична и транзитивна.
:::

::: {.lemma ref="lem:lec06:arith"}
Если $a \equiv b$ и $c \equiv d \pmod m$, то по модулю $m$:

1. $a \pm c \equiv b \pm d$;
2. $ac \equiv bd$;
3. $a^n \equiv b^n$ ($n \in \N$).

*Идея:* $ac - bd = m(bk_2 + dk_1 + mk_1k_2)$; степень — индукцией.
:::

# 7. Простые числа

::: {.definition ref="def:lec07:prime"}
**Простое** число: $p > 1$, делители только $\pm 1, \pm p$.

**Составное**: $n > 1$, не простое.

Отрицательные числа, $0$ и $1$ — ни то ни другое.
:::

::: {.lemma ref="lem:lec07:composite"}
$n > 1$ составное тогда и только тогда, когда $n = km$ с $1 < k, m < n$.
:::

::: {.definition ref="def:lec07:factorization"}
**Разложение** $n \ge 1$: $n = p_1^{a_1} \cdots p_s^{a_s}$, $p_i$ — попарно различные простые, $a_i \in \N$.

- **Степень простого** $p$ в разложении — $0$, если $p$ нет в списке.
- Разложения **существенно одинаковы**, если степени всех простых совпадают.
:::

::: {.theorem ref="thm:lec07:fta"}
Каждое $n \ge 1$ имеет разложение на простые, и любые два его разложения существенно одинаковы.

*Идея:* обе части доказываются минимальным контрпримером. Единственность: у наименьшего «плохого» $n$ общих простых в двух разложениях нет.

Для $p > q$ из разных разложений число $m = (p - q) \cdot \frac{n}{p} < n$ имеет разложения с разной степенью $q$, если $q \nmid p - q$, а $q \mid p - q$ дает $q \mid p$.
:::

::: {.definition ref="def:lec07:deg"}
**Степень простого** $\deg(p, n)$ для $n \ne 0$ — степень простого $p$ в любом разложении $\pm p_1^{a_1} \cdots p_s^{a_s}$ числа $n$; $\deg(p, ab) = \deg(p, a) + \deg(p, b)$.
:::

::: {.theorem ref="thm:lec07:infinite"}
Простых чисел бесконечно много.

*Идея:* простой делитель числа $p_1 \cdots p_n + 1$ не может быть ни одним из $p_i$.
:::

::: {.lemma ref="lem:lec07:criterion"}
Для $a, b \ne 0$ $a \mid b$ тогда и только тогда, когда $\deg(p, a) \le \deg(p, b)$ для всех простых $p$.

*Идея:* $\deg(p, ak) = \deg(p, a) + \deg(p, k)$; обратно $b = a \cdot (\pm \prod p_i^{\beta_i - \alpha_i})$.
:::

# 8. НОД, НОК и тождество Безу

::: {.definition ref="def:lec08:gcd"}
**Наибольший общий делитель**: $d = \gcd(a, b)$ (НОД), если $d \in \N$ и:

1. $d \mid a$, $d \mid b$;
2. каждый общий делитель $a$ и $b$ делит $d$.
:::

::: {.lemma ref="lem:lec08:gcd-exists"}
- НОД существует и единствен;
- $\gcd(0, b) = |b|$;
- для ненулевых $a = \pm \prod p_i^{\alpha_i}$, $b = \pm \prod p_i^{\beta_i}$: $\gcd(a, b) = \prod p_i^{\min(\alpha_i, \beta_i)}$.

*Идея:* единственность — два НОД делят друг друга; существование — признак делимости.
:::

::: {.definition ref="def:lec08:lcm"}
**Наименьшее общее кратное**: $m = \operatorname{lcm}(a, b)$ (НОК), если $m \in \N$ и:

1. $a \mid m$, $b \mid m$;
2. $m$ делит каждое общее кратное $a$ и $b$.

Значит, из $a \mid c$ и $b \mid c$ следует $\operatorname{lcm}(a, b) \mid c$, но не обязательно $ab \mid c$ (это гарантировано при $\gcd(a, b) = 1$: $4 \mid 12$, $6 \mid 12$, $24 \nmid 12$).
:::

::: {.lemma ref="lem:lec08:lcm-exists"}
- НОК существует и единственно;
- $\operatorname{lcm}(0, a) = 0$;
- для ненулевых $a, b$: $\operatorname{lcm}(a, b) = \prod p_i^{\max(\alpha_i, \beta_i)}$.
:::

::: {.proposition ref="prop:lec08:gcd-lcm-props"}
1. $\gcd(a, a) = \operatorname{lcm}(a, a) = |a|$.
2. НОД и НОК симметричны.
3. НОД и НОК ассоциативны.
4. $\gcd(a, \operatorname{lcm}(a, b)) = |a|$ и $\operatorname{lcm}(a, \gcd(a, b)) = |a|$.
5. Главное: $\gcd(a, b) \cdot \operatorname{lcm}(a, b) = |ab|$.

*Идея:* последнее — $\min + \max = \alpha + \beta$.
:::

::: {.lemma ref="lem:lec08:gcd-shift"}
$\gcd(a, b) = \gcd(a + bq, b)$ для любых $a, b, q$.

*Идея:* у двух пар одни и те же общие делители.
:::

::: {.corollary ref="cor:lec08:gcd-rem"}
Если $r$ — остаток от деления $a$ на $b$, то $\gcd(r, b) = \gcd(a, b)$.
:::

::: {.definition ref="def:lec08:coprime"}
**Взаимно простые** числа: $a$ и $b$ взаимно просты, если $\gcd(a, b) = 1$.
:::

::: {.lemma ref="lem:lec08:coprime-equiv"}
Следующие условия равносильны:

1. $\gcd(a, b) = 1$;
2. каждый общий делитель равен $\pm 1$;
3. нет общего простого делителя;
4. (при $a, b \ne 0$) $\min(\deg(p, a), \deg(p, b)) = 0$ для всех простых $p$.
:::

::: {.corollary ref="cor:lec08:divide-gcd"}
Если $(a, b) \ne (0, 0)$, то $\frac{a}{\gcd(a, b)}$ и $\frac{b}{\gcd(a, b)}$ — целые взаимно простые.
:::

::: {.lemma ref="lem:lec08:coprime-divides"}
Если $a \mid bc$ и $\gcd(a, b) = 1$, то $a \mid c$.

*Идея:* $\alpha_i \le \beta_i + \gamma_i$ и $\min(\alpha_i, \beta_i) = 0$ дают $\alpha_i \le \gamma_i$; другое доказательство — умножить $au + bv = 1$ на $c$.
:::

::: {.corollary ref="cor:lec08:cancel"}
Если $ax \equiv ay \pmod m$ и $\gcd(a, m) = 1$, то $x \equiv y \pmod m$.
:::

::: {.theorem ref="thm:lec08:bezout"}
Если $\gcd(a, b) = 1$, то $au + bv = 1$ для некоторых $u, v \in \Z$.

*Идея:* по ПНЧ берем наименьшее $d > 0$ вида $as + bt$.

Остаток от деления $a$ (и $b$) на $d$ того же вида и меньше $d$, поэтому равен $0$; значит, $d$ — общий делитель, $d = 1$.
:::

::: {.corollary ref="cor:lec08:bezout-gcd"}
Для любых $a, b$ существуют $u, v$ с $au + bv = \gcd(a, b)$.

*Идея:* при $a = b = 0$ подходят $u = v = 0$. Иначе Безу для $a / \gcd$ и $b / \gcd$, затем умножить на $\gcd$.
:::

# 9. Теоремы Эйлера и Ферма

::: {.lemma ref="lem:lec09:inverse-exists"}
При $m > 1$ сравнение $ax \equiv 1 \pmod m$ разрешимо тогда и только тогда, когда $\gcd(a, m) = 1$.

*Идея:* $ax + my = 1$ — Безу в одну сторону, общий делитель делит $1$ — в другую.
:::

::: {.corollary ref="cor:lec09:inverse-unique"}
При $m > 1$ и $\gcd(a, m) = 1$ существует единственное $x \in \{0, \dots, m - 1\}$ с $ax \equiv 1 \pmod m$; любое решение сравнимо с ним.
:::

::: {.definition ref="def:lec09:inverse"}
**Обратный** элемент: $a^{-1}$ — обратный к $a$ по модулю $m$: единственное $x \in \{0, \dots, m - 1\}$ с $ax \equiv 1 \pmod m$ (при $m > 1$ и $\gcd(a, m) = 1$); $(a^{-1})^{-1} \equiv a$.
:::

::: {.definition ref="def:lec09:totient"}
**Функция Эйлера**: $\varphi(m)$ при $m > 1$ — количество чисел из $\{0, 1, \dots, m - 1\}$, взаимно простых с $m$.

Для простого $p$ и различных простых $p$, $q$:

- $\varphi(p) = p - 1$;
- $\varphi(pq) = (p - 1)(q - 1)$;
- $\varphi(p^2) = p^2 - p$.
:::

::: {.theorem ref="thm:lec09:euler"}
Если $m > 1$ и $\gcd(a, m) = 1$, то $a^{\varphi(m)} \equiv 1 \pmod m$.

*Идея:* остатки чисел $aq_1, \dots, aq_s$ ($q_i$ — взаимно простые с $m$ остатки) попарно различны и взаимно просты с $m$, то есть совпадают с $q_1, \dots, q_s$; перемножить и сократить на $q_1 \cdots q_s$.
:::

::: {.corollary ref="cor:lec09:fermat"}
Если $p$ простое и $p \nmid a$, то $a^{p-1} \equiv 1 \pmod p$.

Обращение неверно, но верен критерий простоты (без доказательства): $m > 1$ простое тогда и только тогда, когда для некоторого $a$ выполнены оба условия:

- $a^{m-1} \equiv 1 \pmod m$;
- $a^{(m-1)/q} \not\equiv 1 \pmod m$ для каждого простого $q \mid m - 1$.
:::

::: {.proposition ref="prop:lec09:fermat-alt"}
Если $p$ простое, то $a^p \equiv a \pmod p$ для любого $a$; равносильно МТФ.
:::

::: {.corollary ref="cor:lec09:exp-mod"}
Если $m > 1$, $\gcd(a, m) = 1$, $x, y \in \N$ и $\varphi(m) \mid x - y$, то $a^x \equiv a^y \pmod m$.
:::

::: {.definition ref="def:lec09:neg-power"}
**Отрицательная степень** по модулю. При $m > 1$, $\gcd(a, m) = 1$ и $k \in \N$: $a^{-k} = (a^{-1})^k$ по модулю $m$; $a^{-k} \equiv (a^k)^{-1}$.
:::

::: {.lemma ref="lem:lec09:neg-power"}
При $m > 1$ и $\gcd(a, m) = 1$ для всех $x, y \in \Z$:

1. $a^{x+y} \equiv a^x a^y \pmod m$;
2. $a^{xy} \equiv (a^x)^y \pmod m$.

*Идея:* разбор знаков $x$ и $y$ через $(a^{-1})^k \equiv (a^k)^{-1}$.
:::

::: {.corollary ref="cor:lec09:exp-mod-int"}
Если $m > 1$, $\gcd(a, m) = 1$, $x, y \in \Z$ и $\varphi(m) \mid x - y$, то $a^x \equiv a^y \pmod m$.
:::

# 10. Алгоритм Евклида и диофантовы уравнения

::: {.definition ref="def:lec10:euclid"}
**Алгоритм Евклида** для $a$ и $b \ne 0$: $r_0 = a$, $r_1 = b$,
$$r_k = r_{k+1} q_{k+1} + r_{k+2}, \qquad 0 \le r_{k+2} < |r_{k+1}|,$$
пока очередной остаток не равен $0$; $r_s$ — последний ненулевой остаток.
:::

::: {.lemma ref="lem:lec10:euclid-stops"}
Алгоритм Евклида останавливается для любых $a$ и $b \ne 0$.

*Идея:* остатки — строго убывающие натуральные числа; по ПНЧ среди них есть наименьший, и он может быть только нулем.
:::

::: {.lemma ref="lem:lec10:euclid-gcd"}
$\gcd(a, b) = |r_s|$ (при $s \ge 2$ просто $r_s$).

*Идея:* $\gcd(r_k, r_{k+1}) = \gcd(r_{k+1}, r_{k+2})$ на каждом шаге, в конце $\gcd(r_s, 0) = |r_s|$.
:::

::: {.definition ref="def:lec10:extended"}
**Расширенный алгоритм Евклида**: $u_0 = 1$, $v_0 = 0$, $u_1 = 0$, $v_1 = 1$,
$$u_{k+2} = u_k - u_{k+1} q_{k+1}, \qquad v_{k+2} = v_k - v_{k+1} q_{k+1}.$$
:::

::: {.proposition ref="prop:lec10:extended"}
$r_k = a u_k + b v_k$ для всех $k$; в частности, $\gcd(a, b) = \pm(a u_s + b v_s)$.

*Идея:* сильная индукция по $k$ — коэффициенты пересчитываются той же формулой, что и остатки.
:::

::: {.theorem ref="thm:lec10:diophantine"}
При $a, b \ne 0$ уравнение $ax + by = c$ разрешимо в целых числах тогда и только тогда, когда $d = \gcd(a, b) \mid c$.

Тогда все решения — $(x_0 - b't, y_0 + a't)$, $t \in \Z$, где $a' = \frac{a}{d}$, $b' = \frac{b}{d}$, $(x_0, y_0)$ — любое решение.

*Идея:*

- сократить на $d$;
- частное решение — Безу, умноженное на $\frac{c}{d}$;
- из $a'(x_0 - x) = b'(y - y_0)$ и $\gcd(a', b') = 1$ следует $b' \mid x_0 - x$.
:::

# 11. Линейные сравнения

::: {.definition ref="def:lec11:congruence-solution"}
**Решение сравнения** $ax \equiv c \pmod m$ ($m > 1$) — число $x_0$ с $ax_0 \equiv c \pmod m$ и $0 \le x_0 < m$.
:::

::: {.theorem ref="thm:lec11:linear-congruence"}
При $a \ne 0$, $m > 1$, $d = \gcd(a, m)$ сравнение $ax \equiv c \pmod m$ разрешимо тогда и только тогда, когда $d \mid c$.

Тогда у него ровно $d$ решений $x_0, x_0 + m', \dots, x_0 + (d - 1)m'$, где $m' = \frac{m}{d}$, а $x_0$ — единственное число из $[0, m')$ с $m' \mid \frac{a}{d} x_0 - \frac{c}{d}$.

*Идея:* сравнение равносильно уравнению $ax - my = c$ с целым $y$. При $d \mid c$ делим на $d$. Взаимная простота $\frac ad$ и $m'$ дает частное решение по Безу, а разность любых двух решений по $x$ делится на $m'$. Берем остаток $x_0$ при делении найденного $x$ на $m'$ (при $m' = 1$ это $0$) и прибавляем $k m'$ при $k = 0, \dots, d - 1$.
:::

::: {.proposition ref="prop:lec11:pouring"}
Сосудами на $a$ и $b$ литров ($a, b \in \N_+$) можно отмерить $c$ литров тогда и только тогда, когда $\gcd(a, b) \mid c$ и $0 \le c \le \max(a, b)$.

*Идея:* все объемы всегда имеют вид $ax + by$; при $a \le b$ для $c = b$ достаточно наполнить большой сосуд. Нулевой объем есть в начале. Для $0 < c < b$ переливание малого сосуда в большой дает в большом остатки чисел $ka$ по модулю $b$, а $ak \equiv c \pmod b$ разрешимо при $\gcd(a, b) \mid c$.
:::

::: {.proposition ref="prop:lec11:brute-force"}
Значение многочлена с целыми коэффициентами по модулю $m$ зависит только от остатков аргументов; поэтому все решения полиномиального сравнения находятся перебором кортежей остатков $0, \dots, m - 1$.
:::

# 12. Системы сравнений и КТО

::: {.definition ref="def:lec12:lcm-many"}
**НОК** нескольких чисел: $\mu = \operatorname{lcm}(c_1, \dots, c_n)$, если $\mu \in \N$ и:

1. все $c_i \mid \mu$;
2. $\mu$ делит каждое общее кратное $c_1, \dots, c_n$.
:::

::: {.lemma ref="lem:lec12:lcm-many" status="на лекции не доказывалось"}
- НОК нескольких чисел существует и единственно;
- равен $0$, если некоторое $c_i = 0$;
- равен $\prod_j p_j^{\max_i \gamma_{ij}}$ для ненулевых $c_i = \pm \prod_j p_j^{\gamma_{ij}}$.
:::

::: {.corollary ref="cor:lec12:mod-lcm"}
При $m_1, \dots, m_n > 1$: $x \equiv y \pmod{m_i}$ для всех $i$ тогда и только тогда, когда $x \equiv y \pmod{\operatorname{lcm}(m_1, \dots, m_n)}$.
:::

::: {.definition ref="def:lec12:system"}
**Решение системы сравнений** $P_i(x) \equiv 0 \pmod{m_i}$, $i = 1, \dots, n$, — число $x$, удовлетворяющее всем сравнениям, с $0 \le x < \mu = \operatorname{lcm}(m_1, \dots, m_n)$.
:::

::: {.lemma ref="lem:lec12:system-reduce"}
Целое $y$ удовлетворяет системе тогда и только тогда, когда $y \equiv x \pmod \mu$ для некоторого решения $x$.

*Идея:* взять остаток $y$ по модулю $\mu$; так как $m_i \mid \mu$, значения многочленов по модулю $m_i$ не меняются.
:::

::: {.corollary ref="cor:lec12:system-disjunction"}
Система с решениями $z_1, \dots, z_s$ равносильна совокупности $x \equiv z_1 \pmod \mu$ или … или $x \equiv z_s \pmod \mu$. Раскрывая скобки в конъюнкции таких совокупностей, любую систему сводят к системам простейшего вида $x \equiv a_i \pmod{m_i}$.
:::

::: {.definition ref="def:lec12:pairwise"}
**Попарно взаимно простые** числа: $c_1, \dots, c_n$ попарно взаимно просты, если $\gcd(c_i, c_j) = 1$ при всех $i \ne j$.
:::

::: {.lemma ref="lem:lec12:lcm-coprime"}
Для попарно взаимно простых $c_1, \dots, c_n$: $\operatorname{lcm}(c_1, \dots, c_n) = |c_1 \cdots c_n|$.

*Идея:* у каждого простого положительна степень не более чем в одном $c_i$, поэтому сумма степеней равна максимуму.
:::

::: {.theorem ref="thm:lec12:crt"}
Если $m_1, \dots, m_n > 1$ попарно взаимно просты, то для любых $a_1, \dots, a_n$ система $x \equiv a_i \pmod{m_i}$ имеет единственное решение $x$ с $0 \le x < m_1 \cdots m_n$.

*Идея:*

- единственность — НОК модулей равен произведению;
- существование — индукция по $n$: первые $n$ сравнений сворачиваются в $x \equiv x_0 \pmod \mu$, и при $mu + \mu v = 1$ число $x_1 = mu \cdot x_0 + \mu v \cdot a$ решает пару $x \equiv x_0 \pmod \mu$, $x \equiv a \pmod m$.
:::

::: {.proposition ref="prop:lec12:crt-explicit" status="на лекции не доказывалось"}
Пусть $m_1, \dots, m_n > 1$ попарно взаимно просты, $M = m_1 \cdots m_n$, $M_i = M / m_i$ и $M_i y_i \equiv 1 \pmod{m_i}$. Тогда число
$$x = a_1 M_1 y_1 + \dots + a_n M_n y_n$$
удовлетворяет системе $x \equiv a_i \pmod{m_i}$; его остаток по модулю $M$ — решение.
:::

::: {.proposition ref="prop:lec12:count-solutions" status="на лекции не доказывалось"}
Если $\gcd(m_1, m_2) = 1$ и у $P(x) \equiv 0$ есть $N_1$ решений по модулю $m_1$ и $N_2$ по модулю $m_2$, то по модулю $m_1 m_2$ у него ровно $N_1 N_2$ решений.
:::

# 13. Множества, включение, равенство

::: {.axiom ref="ax:lec13:foundation"}
Нет бесконечных цепочек $x_0 \ni x_1 \ni x_2 \ni \dots$
:::

::: {.proposition ref="prop:lec13:not-self"}
$a \notin a$ для любого $a$.

*Идея:* иначе цепочка $\dots \in a \in a$.
:::

::: {.proposition ref="prop:lec13:no-cycle"}
Нет множеств $a$, $b$ с $a \in b$ и $b \in a$.

*Идея:* иначе цепочка $\dots \in b \in a \in b \in a$.
:::

::: {.definition ref="def:lec13:subset"}
**Подмножество**: $A \subseteq B \iff \forall x\, (x \in A \Rightarrow x \in B)$; собственное подмножество — $A \subseteq B$, $A \ne B$.
:::

::: {.definition ref="def:lec13:equal"}
**Равенство множеств**: $A = B \iff \forall x\, (x \in A \iff x \in B)$.
:::

::: {.lemma ref="lem:lec13:subset"}
1. $A \subseteq A$;
2. $A \subseteq B \subseteq C \Rightarrow A \subseteq C$;
3. $A = B \iff A \subseteq B \wedge B \subseteq A$.

*Идея:* произвольный элемент.
:::

::: {.corollary ref="cor:lec13:equal"}
- $A = A$;
- $A = B \wedge B = C \Rightarrow A = C$;
- $A = B \Rightarrow B = A$.

*Идея:* свести к двум включениям и применить свойства $\subseteq$.
:::

::: {.axiom ref="ax:lec13:equality"}
Если $x = y$, то $x \in z \iff y \in z$ для любого $z$.
:::

::: {.corollary ref="cor:lec13:substitution" status="без доказательства"}
Принцип замены: если $x = y$, то $\varphi(x) \iff \varphi(y)$ для любого свойства $\varphi$.
:::

::: {.axiom ref="ax:lec13:listing"}
Для любого $n \ge 1$ и любых множеств $a_1, \dots, a_n$ существует множество $\{a_1, \dots, a_n\}$: $x \in \{a_1, \dots, a_n\} \iff x = a_1 \vee \ldots \vee x = a_n$. Двух элементов запись $\{a, b\}$ не гарантирует: $\{a, b\} = \{a\} \iff a = b$.
:::

::: {.definition ref="def:lec13:singleton"}
**Синглетон** множества $a$ — множество $\{a\}$; $y \in \{a\} \iff y = a$.
:::

::: {.proposition ref="prop:lec13:not-singleton"}
$a \ne \{a\}$ для любого $a$.

*Идея:* иначе $a \in \{a\} = a$.
:::

::: {.axiom ref="ax:lec13:specification"}
Существует $\{x \in A \mid \varphi(x)\}$: $y \in \{x \in A \mid \varphi(x)\} \iff y \in A \wedge \varphi(y)$.
:::

::: {.definition ref="def:lec13:empty"}
**Пустое** множество: $E$ пусто, если $\forall x\, (x \notin E)$; $\varnothing = \{x \in \N \mid x \ne x\}$.
:::

::: {.lemma ref="lem:lec13:empty" status="на лекции не доказывалось"}
1. Пустое множество — подмножество любого.
2. Любые два пустых множества равны.

*Идея:* пустая истина.
:::

::: {.corollary ref="cor:lec13:empty-unique" status="на лекции не доказывалось"}
$\varnothing$ — единственное пустое множество: например, $\{x \in \Z \mid x^2 = -1\} = \{x \in \R \mid x \ne x\} = \varnothing$.
:::

::: {.definition ref="def:lec13:bounded"}
**Ограниченные кванторы**: $\forall x \in A\ \varphi \equiv \forall x\, (x \in A \to \varphi)$, $\exists x \in A\ \varphi \equiv \exists x\, (x \in A \wedge \varphi)$.
:::

::: {.proposition ref="prop:lec13:bounded-neg" status="на лекции не доказывалось"}
$\neg\forall x \in A\ \varphi \equiv \exists x \in A\ \neg\varphi$, $\neg\exists x \in A\ \varphi \equiv \forall x \in A\ \neg\varphi$.

*Идея:* отрицание кванторов и $\neg(P \to Q) \equiv P \wedge \neg Q$.
:::

# 14. Парадокс Рассела, булеан, алгебра множеств

::: {.lemma ref="lem:lec14:russell" status="на лекции не доказывалось"}
Нет $R$ с $\forall x\, (x \in R \iff x \notin x)$.

*Идея:* подставить $x := R$.
:::

::: {.corollary ref="cor:lec14:no-universal" status="на лекции не доказывалось"}
$\{x \in A \mid x \notin x\} \notin A$; множества всех множеств нет.

*Идея:* рассуждение Рассела внутри $A$.
:::

::: {.axiom ref="ax:lec14:powerset"}
Существует $\mathcal{P}(A)$ (булеан, множество-степень): $x \in \mathcal{P}(A) \iff x \subseteq A$. Всегда $\varnothing, A \in \mathcal{P}(A)$.
:::

::: {.axiom ref="ax:lec14:union"}
Существует $\bigcup A$: $x \in \bigcup A \iff \exists \alpha\, (x \in \alpha \wedge \alpha \in A)$.

Индексная запись: $\bigcup_{i \in I} A_i := \bigcup\{A_i \mid i \in I\}$, то есть $x \in \bigcup_{i \in I} A_i \iff \exists i \in I\ (x \in A_i)$.

Пересечение непустого семейства $A$ аксиомы не требует: $\bigcap A = \{x \in \alpha_0 \mid \forall \alpha \in A\ (x \in \alpha)\}$ для любого $\alpha_0 \in A$; $\bigcap \varnothing$ не определено.
:::

::: {.definition ref="def:lec14:operations"}
**Операции** над множествами:

- $A \cup B = \bigcup\{A, B\}$;
- $A \cap B = \{x \in A \mid x \in B\}$;
- $A \setminus B = \{x \in A \mid x \notin B\}$.

Множества $A$ и $B$ **пересекаются**, если $A \cap B \ne \varnothing$.
:::

::: {.lemma ref="lem:lec14:basic-incl" status="на лекции не доказывалось"}
- $A \cap B \subseteq A \subseteq A \cup B$;
- $A \cap B \subseteq B \subseteq A \cup B$;
- $A \setminus B \subseteq A$ и $(A \setminus B) \cap B = \varnothing$.

*Идея:* каждое включение — тавтология о принадлежности.
:::

::: {.lemma ref="lem:lec14:subset-equiv"}
Для любых множеств $A$ и $B$ равносильны условия:

1. $A \subseteq B$;
2. $A \cap B = A$;
3. $A \cup B = B$.

*Идея:* доказать по кругу: из (1) следует (2), из (2) — (3), из (3) — (1).
:::

::: {.definition ref="def:lec14:complement"}
**Дополнение**: $\bar A = U \setminus A$ для $A \subseteq U$.
:::

::: {.lemma ref="lem:lec14:diff-complement"}
$A \setminus B = A \cap \bar B$ для любых $A, B \subseteq U$.

*Идея:* из $x \in A$ следует $x \in U$, поэтому условие $x \notin B$ можно заменить на $x \in \bar B$.
:::

::: {.theorem ref="thm:lec14:identities" status="набросок доказательства"}
Для любого множества $U$ и любых $A, B, C \subseteq U$:

1. Идемпотентность: $A \cap A = A \cup A = A$.
2. Коммутативность $\cap$ и $\cup$.
3. Ассоциативность $\cap$ и $\cup$.
4. Поглощение: $A \cap (A \cup B) = A$, $A \cup (A \cap B) = A$.
5. Дистрибутивность: $A \cap (B \cup C) = (A \cap B) \cup (A \cap C)$, $A \cup (B \cap C) = (A \cup B) \cap (A \cup C)$.
6. $\bar{\bar A} = A$.
7. Законы де Моргана: $\overline{A \cap B} = \bar A \cup \bar B$, $\overline{A \cup B} = \bar A \cap \bar B$.
8. $A \cap \varnothing = \varnothing$, $A \cup \varnothing = A$, $A \cap U = A$, $A \cup U = U$, $\bar\varnothing = U$, $\bar U = \varnothing$.
9. $A \cap \bar A = \varnothing$, $A \cup \bar A = U$.

Де Морган для разности (без универсума):

- $A \setminus (B \cup C) = (A \setminus B) \cap (A \setminus C)$;
- $A \setminus (B \cap C) = (A \setminus B) \cup (A \setminus C)$.

*Идея:* поэлементный перевод в логические эквивалентности; на практике — таблица принадлежности из $2^k$ строк.
:::

# 15. Пары, кортежи, декартово произведение

::: {.definition ref="def:lec15:pair"}
**Упорядоченная пара**: $(a, b) = \{\{a\}, \{a, b\}\}$ (по Куратовскому); $(a, a) = \{\{a\}\}$. Компоненты восстанавливаются: $\bigcup (a, b) = \{a, b\}$, $\bigcap (a, b) = \{a\}$.
:::

::: {.lemma ref="lem:lec15:pair"}
$(a, b) = (c, d) \iff a = c \wedge b = d$.

*Идея:* из $\{a\} \in (c, d)$ получить $a = c$, затем разобрать $\{a, b\} = \{c\}$ и $\{a, b\} = \{c, d\}$.
:::

::: {.corollary ref="cor:lec15:pair-swap" status="на лекции не доказывалось"}
$(a, b) = (b, a) \iff a = b$.
:::

::: {.lemma ref="lem:lec15:pair-pp"}
Если $a, b \in X$, то $(a, b) \in \mathcal{P}(\mathcal{P}(X))$.

*Идея:* $\{a\}$ и $\{a, b\}$ — элементы $\mathcal{P}(X)$.
:::

::: {.definition ref="def:lec15:product"}
**Декартово произведение**:
$$A \times B = \{z \in \mathcal{P}(\mathcal{P}(A \cup B)) \mid \exists a \in A\ \exists b \in B\ z = (a, b)\}.$$
:::

::: {.lemma ref="lem:lec15:product-elements"}
$z \in A \times B \iff \exists x\, \exists y\, (z = (x, y) \wedge x \in A \wedge y \in B)$.

*Идея:* если $x \in A$ и $y \in B$, то $(x, y) \in \mathcal{P}(\mathcal{P}(A \cup B))$.
:::

::: {.lemma ref="lem:lec15:product-coord"}
$(u, v) \in A \times B \iff u \in A \wedge v \in B$.

*Идея:* критерий равенства пар.
:::

::: {.definition ref="def:lec15:tuple"}
**Кортеж** ($n$-ка) длины $n \ge 2$: $(a_1, \dots, a_n, a_{n+1}) = ((a_1, \dots, a_n), a_{n+1})$, начиная с пары $(a_1, a_2)$.
:::

::: {.lemma ref="lem:lec15:tuple" status="набросок доказательства"}
Для любого $n \ge 2$: $(a_1, \dots, a_n) = (b_1, \dots, b_n)$ тогда и только тогда, когда $a_i = b_i$ при всех $1 \le i \le n$.

*Идея:* индукция по $n$ и критерий равенства пар.
:::

::: {.definition ref="def:lec15:product-n"}
**Произведение нескольких множеств** при $n \ge 2$: $A_1 \times \ldots \times A_n \times A_{n+1} = (A_1 \times \ldots \times A_n) \times A_{n+1}$, скобки слева.
:::

::: {.lemma ref="lem:lec15:product-n" status="набросок доказательства"}
Для любого $n \ge 2$:

1. $z \in A_1 \times \ldots \times A_n$ тогда и только тогда, когда $z = (x_1, \dots, x_n)$ для некоторых $x_1 \in A_1, \dots, x_n \in A_n$.
2. $(b_1, \dots, b_n) \in A_1 \times \ldots \times A_n \iff b_i \in A_i$ при всех $i$.

*Идея:* индукция по $n$; второй пункт — из первого и критерия равенства кортежей.
:::

::: {.definition ref="def:lec15:power"}
**Декартова степень**:

- $A^0 = \{\varnothing\}$;
- $A^1 = A$;
- $A^{n+1} = A^n \times A$ при $n \ge 1$ (при $n = 0$ в общем случае неверно).
Так, $\R^3 = \R^2 \times \R$ и $(x, y, z) = ((x, y), z)$, но $\R \times \R^2 \ne \R^3$.
:::

# 16. Бинарные отношения

::: {.definition ref="def:lec16:relation"}
**Бинарное отношение** между $A$ и $B$ — любое $R \subseteq A \times B$; при $A = B$ — отношение на $A$. Запись $xRy$ означает $(x, y) \in R$.
:::

::: {.definition ref="def:lec16:dom-rng"}
**Область определения и значений**:

- $\operatorname{dom} R = \{a \mid \exists b\, (a, b) \in R\}$;
- $\operatorname{rng} R = \{b \mid \exists a\, (a, b) \in R\}$;
- **поле** — $\operatorname{dom} R \cup \operatorname{rng} R$.
:::

::: {.definition ref="def:lec16:identity"}
**Тождественное отношение**: $\mathrm{id}_A = \{(x, x) \mid x \in A\}$.
:::

::: {.definition ref="def:lec16:converse"}
**Обратное отношение**: $R^{-1} = \{(b, a) \mid (a, b) \in R\}$.

- $(b, a) \in R^{-1} \iff (a, b) \in R$;
- $\operatorname{dom} R^{-1} = \operatorname{rng} R$;
- $\operatorname{rng} R^{-1} = \operatorname{dom} R$.
:::

::: {.definition ref="def:lec16:complement"}
**Дополнение** отношения. Для $R \subseteq A \times B$: $\overline{R} = (A \times B) \setminus R$ (зависит от выбора $A$ и $B$).
:::

::: {.lemma ref="lem:lec16:converse-props"}
1. $(P^{-1})^{-1} = P$;
2. $(P \cup Q)^{-1} = P^{-1} \cup Q^{-1}$;
3. $(P \cap Q)^{-1} = P^{-1} \cap Q^{-1}$;
4. для $P \subseteq A \times B$: $(\overline{P})^{-1} = \overline{P^{-1}}$ (дополнения до $A \times B$ и $B \times A$).

*Идея:* цепочка равносильностей для произвольной пары.
:::

::: {.corollary ref="cor:lec16:converse-mono"}
Если $P \subseteq Q$, то $P^{-1} \subseteq Q^{-1}$.

*Идея:* $Q = P \cup Q$ и обращение объединения.
:::

::: {.proposition ref="prop:lec16:converse-ne-complement"}
Если $R \subseteq A \times B$, $A \ne \varnothing$, $B \ne \varnothing$, то $R^{-1} \ne \overline{R}$.

*Идея:* $R = \varnothing$ не подходит; из $(a, b) \in R$ получаем $b \in A \cap B$, и для пары $(b, b)$ выходит $(b, b) \in R \iff (b, b) \notin R$.
:::

::: {.definition ref="def:lec16:composition"}
**Композиция**: $Q \circ P = \{(a, c) \mid \exists b\, (aPb \wedge bQc)\}$ — сначала $P$, потом $Q$.
:::

::: {.proposition ref="prop:lec16:identity-unit"}
Если $R \subseteq A \times B$, то $R \circ \mathrm{id}_A = R = \mathrm{id}_B \circ R$.
:::

::: {.theorem ref="thm:lec16:assoc"}
$R \circ (Q \circ P) = (R \circ Q) \circ P$.

*Идея:* обе части — «путь $P$, $Q$, $R$»; переставить $\exists b\, \exists c$ и вносить/выносить конъюнкт, не зависящий от переменной квантора.
:::

::: {.theorem ref="thm:lec16:converse-comp"}
$(Q \circ P)^{-1} = P^{-1} \circ Q^{-1}$.

*Идея:* $(c, a) \in Q \circ P \iff \exists b\, (cPb \wedge bQa) \iff \exists b\, (aQ^{-1}b \wedge bP^{-1}c)$.
:::

::: {.lemma ref="lem:lec16:distrib"}
1. $(P \cup Q) \circ R = (P \circ R) \cup (Q \circ R)$;
2. $(P \cap Q) \circ R \subseteq (P \circ R) \cap (Q \circ R)$, и включение бывает строгим.

Так же слева: $R \circ (P \cup Q) = (R \circ P) \cup (R \circ Q)$.

*Идея:* $\exists$ проходит сквозь $\vee$, но из $\exists (A \wedge B)$ следует лишь $\exists A \wedge \exists B$; левая версия — обращением.
:::

::: {.definition ref="def:lec16:image"}
**Образ** $R[X] = \{b \mid \exists a \in X\ aRb\}$.

**Прообраз** $R^{-1}[X] = \{a \mid \exists b \in X\ aRb\}$.
:::

::: {.proposition ref="prop:lec16:image-props"}
1. $R[X \cup Y] = R[X] \cup R[Y]$;
2. $X \subseteq Y \Rightarrow R[X] \subseteq R[Y]$;
3. $R[\varnothing] = \varnothing$;
4. $R[X \cap Y] \subseteq R[X] \cap R[Y]$ (бывает строго);
5. $(R \circ Q)[X] = R[Q[X]]$.

*Идея:* те же законы о кванторах, что и для композиции; включение для $\cap$ — из монотонности.
:::

# 17. Функции

::: {.definition ref="def:lec17:functional-injective"}
**Функциональное** и **инъективное** отношения (для всех $x$, $y$, $z$):

- $R$ функционально, если $(xRy \wedge xRz) \Longrightarrow y = z$;
- инъективно, если $(yRx \wedge zRx) \Longrightarrow y = z$.
:::

::: {.definition ref="def:lec17:total-surjective"}
**Тотальное** и **сюръективное** отношения:

- $R$ тотально для $Z$, если $\forall x \in Z\ \exists y\ xRy$ (то есть $Z \subseteq \operatorname{dom} R$);
- сюръективно для $Z$, если $\forall x \in Z\ \exists y\ yRx$ (то есть $Z \subseteq \operatorname{rng} R$).

Для $R \subseteq A \times B$ по умолчанию $Z = A$ для тотальности и $Z = B$ для сюръективности.
:::

::: {.lemma ref="lem:lec17:duality"}
1. $R$ функционально $\iff$ $R^{-1}$ инъективно; $R$ инъективно $\iff$ $R^{-1}$ функционально.
2. $R$ тотально для $Z$ $\iff$ $R^{-1}$ сюръективно для $Z$; $R$ сюръективно для $Z$ $\iff$ $R^{-1}$ тотально для $Z$.

*Идея:* $xRy \iff yR^{-1}x$ превращает одно определение в другое; вторые половины — применением первых к $R^{-1}$.
:::

::: {.lemma ref="lem:lec17:composition"}
Пусть $Q \subseteq A \times B$, $R \subseteq B \times C$. Тогда:

1. если $Q$ и $R$ функциональны, то $R \circ Q$ функционально;
2. если $Q$ и $R$ инъективны, то $R \circ Q$ инъективно;
3. если $Q$ тотально для $A$, а $R$ — для $B$, то $R \circ Q$ тотально для $A$;
4. если $Q$ сюръективно для $B$, а $R$ — для $C$, то $R \circ Q$ сюръективно для $C$.

*Идея:* функциональность и тотальность — прямо по путям из двух стрелок; инъективность и сюръективность — двойственностью и $(R \circ Q)^{-1} = Q^{-1} \circ R^{-1}$.
:::

::: {.proposition ref="prop:lec17:cap"}
1. Если $R$ инъективно, то $R[X \cap Y] = R[X] \cap R[Y]$.
2. Если $R$ функционально, то $R^{-1}[X \cap Y] = R^{-1}[X] \cap R^{-1}[Y]$.

*Идея:* две стрелки в общую точку образа выходят из одной точки; для прообраза — применить к инъективному $R^{-1}$.
:::

::: {.proposition ref="prop:lec17:preimage-image"}
Если $R \subseteq A \times B$ тотально и $X \subseteq A$, то $X \subseteq R^{-1}[R[X]]$ (равенство не обязательно даже для функций).
:::

::: {.definition ref="def:lec17:function"}
**Функция**: $f \subseteq A \times B$ — функция из $A$ в $B$ ($f\colon A \to B$), если $f$ функционально и тотально для $A$. Тогда $\operatorname{dom} f = A$, $\operatorname{rng} f \subseteq B$; множество $B$ функцией не определяется.
:::

::: {.definition ref="def:lec17:value"}
**Значение функции**. Для $f\colon A \to B$ и $x \in A$ значение $f(x)$ — единственный $y$ с $(x, y) \in f$; $f[\{x\}] = \{f(x)\}$.
:::

::: {.lemma ref="lem:lec17:equality"}
Для $f\colon A \to B$, $g\colon C \to D$: $f = g \iff A = C \wedge \forall x \in A\ f(x) = g(x)$.

*Идея:* $A = \operatorname{dom} f$; при равных значениях каждая пара $f$ лежит в $g$ и наоборот.
:::

::: {.proposition ref="prop:lec17:comp-values"}
Если $f\colon A \to B$, $g\colon B \to C$, то $g \circ f\colon A \to C$ и $(g \circ f)(a) = g(f(a))$.

*Идея:* лемма о композиции; путь $a \to f(a) \to g(f(a))$.
:::

::: {.definition ref="def:lec17:functions-set"}
**Множество функций**: $B^A = \{f \in \mathcal{P}(A \times B) \mid f\colon A \to B\}$; $B^\varnothing = \{\varnothing\}$, $\varnothing^A = \varnothing$ при $A \ne \varnothing$.
:::

::: {.definition ref="def:lec17:bijection"}
**Инъекция**, **сюръекция**, **биекция**. Функция $f\colon A \to B$:

- инъекция, если инъективна;
- сюръекция, если сюръективна для $B$;
- биекция (взаимно однозначное соответствие), если и то и другое.
:::

::: {.proposition ref="prop:lec17:by-values"}
Для $f\colon A \to B$:

1. инъективна тогда и только тогда, когда из $f(x) = f(y)$ при $x, y \in A$ следует $x = y$;
2. сюръективна тогда и только тогда, когда $\forall y \in B\ \exists x \in A\ f(x) = y$.
:::

::: {.lemma ref="lem:lec17:bijection-converse"}
$R \subseteq A \times B$ — биекция из $A$ в $B$ $\iff$ $R^{-1}$ — биекция из $B$ в $A$ (обратная функция $f^{-1}$).

*Идея:* двойственность переставляет четыре свойства.
:::

::: {.corollary ref="cor:lec17:bijection-comp"}
- Если $f\colon A \to B$ и $g\colon B \to C$ — биекции (инъекции, сюръекции), то $g \circ f\colon A \to C$ — биекция (инъекция, сюръекция).
- Для биекций $(g \circ f)^{-1} = f^{-1} \circ g^{-1}$.
:::

::: {.lemma ref="lem:lec17:criteria"}
Для $R \subseteq A \times B$:

1. функционально $\iff$ $R \circ R^{-1} \subseteq \mathrm{id}_B$;
2. инъективно $\iff$ $R^{-1} \circ R \subseteq \mathrm{id}_A$;
3. сюръективно $\iff$ $\mathrm{id}_B \subseteq R \circ R^{-1}$;
4. тотально $\iff$ $\mathrm{id}_A \subseteq R^{-1} \circ R$.

*Идея:* $(x, y) \in R \circ R^{-1} \iff \exists z\, (zRx \wedge zRy)$; пункты 2 и 4 — применить 1 и 3 к $R^{-1}$.
:::

::: {.corollary ref="cor:lec17:bijection-inverse"}
$R \subseteq A \times B$ — биекция из $A$ в $B$ $\iff$ $R^{-1} \circ R = \mathrm{id}_A$ и $R \circ R^{-1} = \mathrm{id}_B$.
:::

# 18. Равномощность и теорема Кантора

::: {.definition ref="def:lec18:equinumerous"}
**Равномощные** множества: $A \sim B$ ($A$ и $B$ равномощны), если существует биекция $f\colon A \to B$; запись $A \sim_f B$.
:::

::: {.lemma ref="lem:lec18:equiv"}
1. $A \sim A$;
2. $A \sim B \Rightarrow B \sim A$;
3. $A \sim B \wedge B \sim C \Rightarrow A \sim C$.

*Идея:* $\mathrm{id}_A$, обратная биекция, композиция биекций.
:::

::: {.proposition ref="prop:lec18:onto-image"}
Если $f\colon A \to B$ — инъекция, то $A \sim_f f[A]$ и $X \sim f[X]$ для всех $X \subseteq A$.
:::

::: {.proposition ref="prop:lec18:glue"}
Если $A \cap C = \varnothing$, $B \cap D = \varnothing$, $A \sim_f B$ и $C \sim_g D$, то $A \cup C \sim_{f \cup g} B \cup D$.

*Идея:* $f \cup g$ — функция, так как области не пересекаются; инъективность внутри куска — от $f$ или $g$, между кусками — из $B \cap D = \varnothing$.
:::

::: {.theorem ref="thm:lec18:cantor"}
$A \nsim \mathcal{P}(A)$ для любого $A$; более того, сюръекции $A \to \mathcal{P}(A)$ нет.

*Идея:* диагональное множество $X = \{a \in A \mid a \notin \varphi(a)\}$ отличается от каждого $\varphi(a)$ в точке $a$.
:::

::: {.theorem ref="thm:lec18:arithmetic"}
1. Если $A \sim B$, то $A \times C \sim B \times C$, $A^C \sim B^C$, $C^A \sim C^B$.
2. $A \times B \sim B \times A$.
3. $(A \times B) \times C \sim A \times (B \times C)$.
4. $(A \times B)^C \sim A^C \times B^C$.
5. $(C^B)^A \sim C^{A \times B}$.

*Идея:* явные биекции:

- $C^A \to C^B$ — $f \mapsto f \circ \varphi^{-1}$;
- последний пункт — обратное к каррированию отображение $f \mapsto ((a, b) \mapsto (f(a))(b))$.
:::

# 19. Индикаторы и теорема КШБ

::: {.definition ref="def:lec19:n-set"}
**Множество** $\mathbf{n}$: $\mathbf{n} = \{k \in \N \mid k < n\} = \{0, \dots, n - 1\}$; $\mathbf{0} = \varnothing$, $\mathbf{2} = \{0, 1\}$.
:::

::: {.definition ref="def:lec19:indicator"}
**Индикатор**. Для $A \subseteq X$ индикатор $1_A\colon X \to \mathbf{2}$: $1_A(x) = 1$ при $x \in A$, $0$ при $x \notin A$.
:::

::: {.lemma ref="lem:lec19:indicator-eq"}
Для $A, B \subseteq X$: $A = B \iff 1_A = 1_B$.
:::

::: {.lemma ref="lem:lec19:powerset"}
$\mathcal{P}(X) \sim \mathbf{2}^X$.

*Идея:* $A \mapsto 1_A$; прообраз функции $g$ — множество $g^{-1}[\{1\}]$.
:::

::: {.proposition ref="prop:lec19:indicator-ops"}
- $1_{B \cap C} = 1_B 1_C$;
- $1_{B \cup C} = 1_B + 1_C - 1_B 1_C$;
- $1_{\overline{B}} = 1 - 1_B$;
- $B \subseteq C \iff 1_B \le 1_C$ всюду.

*Идея:* перебор четырех случаев; $1_B^2 = 1_B$.
:::

::: {.theorem ref="thm:lec19:tuples"}
$A^n \sim A^{\mathbf{n}}$ для любого $A$ и $n \in \N$; биекция $A^{\mathbf{n}} \to A^n$ — $f \mapsto (f(0), \dots, f(n - 1))$.

*Идея:* индукция по $n$: функция на $\mathbf{m + 1}$ — это её сужение на $\mathbf{m}$ плюс значение в точке $m$, а кортеж длины $m + 1$ — кортеж длины $m$ плюс компонента.
:::

::: {.definition ref="def:lec19:embedding"}
**Вложение**: $A \lesssim B$ ($A$ вкладывается в $B$), если существует инъекция $f\colon A \to B$ (вложение); запись $A \lesssim_f B$.
:::

::: {.lemma ref="lem:lec19:embed-props"}
1. $A \lesssim A$;
2. $A \lesssim B \wedge B \lesssim C \Rightarrow A \lesssim C$;
3. $A \sim B \Rightarrow A \lesssim B \wedge B \lesssim A$;
4. $A \lesssim B \iff \exists D \subseteq B\ A \sim D$.
:::

::: {.theorem ref="thm:lec19:csb" status="без доказательства"}
Если $A \lesssim B$ и $B \lesssim A$, то $A \sim B$.
:::

::: {.corollary ref="cor:lec19:powerset-not-embed"}
$\mathcal{P}(A) \not\lesssim A$ ни для какого $A$.

*Идея:* $A \lesssim \mathcal{P}(A)$ через $x \mapsto \{x\}$, затем теорема Кантора — Шрёдера — Бернштейна и теорема Кантора.
:::

::: {.definition ref="def:lec19:strict"}
**Строгое вложение**: $A \lnsim B$, если $A \lesssim B$ и $A \nsim B$; по теореме Кантора — Шрёдера — Бернштейна это то же, что $A \lesssim B$ и $B \not\lesssim A$.
:::

::: {.definition ref="def:lec19:countable"}
**Счетное** множество: $X$ счетно, если $X \sim \N$. Счетны $\Z$, $\Q$ и $\N^k$ при $k \ge 1$; $\mathcal{P}(\N) \sim \R$ (принимается без доказательства) — нет.
:::

# 20. Конечные множества

::: {.definition ref="def:lec20:finite"}
**Конечное** множество: $A$ конечно, если $A \sim \mathbf{n}$ для некоторого $n \in \N$; иначе бесконечно.
:::

::: {.definition ref="def:lec20:restriction"}
**Сужение** $f\colon A \to B$ на $X \subseteq A$: $f \restriction X = f \cap (X \times B)\colon X \to B$.
:::

::: {.lemma ref="lem:lec20:n1-n"}
Инъекции $\mathbf{n + 1} \to \mathbf{n}$ не существует.

*Идея:* наименьший контрпример $n = m + 1$; переставив $f(n)$ и $m$, получаем инъекцию $\mathbf{m + 1} \to \mathbf{m}$.
:::

::: {.theorem ref="thm:lec20:pigeonhole"}
При $m > n$ никакая $f\colon \mathbf{m} \to \mathbf{n}$ не инъективна, $\mathbf{m} \not\lesssim \mathbf{n}$.

*Идея:* $\mathbf{n + 1} \subseteq \mathbf{m}$.
:::

::: {.corollary ref="cor:lec20:distinct"}
$m \ne n \Rightarrow \mathbf{m} \nsim \mathbf{n}$.
:::

::: {.corollary ref="cor:lec20:unique"}
Для конечного $A$ число $n$ с $A \sim \mathbf{n}$ единственно.
:::

::: {.definition ref="def:lec20:cardinality"}
**Мощность**: $|A|$ — единственное $n$ с $A \sim \mathbf{n}$ (мощность, число элементов конечного $A$); для конечных $A \sim B \iff |A| = |B|$.
:::

::: {.theorem ref="thm:lec20:no-surjection"}
При $m > n$ никакая $f\colon \mathbf{n} \to \mathbf{m}$ не сюръективна.

*Идея:* наименьший прообраз дает инъекцию $\mathbf{m} \to \mathbf{n}$.
:::

::: {.lemma ref="lem:lec20:invariant"}
Конечность, бесконечность и счетность сохраняются при $\sim$.
:::

::: {.lemma ref="lem:lec20:countable-infinite"}
Если $A$ счетно и $A \lesssim B$, то $B$ бесконечно.
:::

::: {.lemma ref="lem:lec20:subset-n" status="набросок доказательства"}
Любое $A \subseteq \N$ конечно или счетно.

*Идея:* перечислить элементы по возрастанию.
:::

::: {.corollary ref="cor:lec20:sub-countable"}
$A \lesssim B$, $B$ счетно $\Rightarrow$ $A$ конечно или счетно.
:::

::: {.corollary ref="cor:lec20:sub-finite"}
$A \lesssim B$, $B$ конечно $\Rightarrow$ $A$ конечно и $|A| \le |B|$.
:::

::: {.definition ref="def:lec20:uncountable"}
**Несчетное множество** — бесконечное и не счетное; конечные и счетные вместе — не более чем счетные (это ровно $A \lesssim \N$).
:::

::: {.lemma ref="lem:lec20:infinite-n" status="набросок доказательства"}
Если $A$ бесконечно, то $\N \lesssim A$.
:::

::: {.corollary ref="cor:lec20:infinite-iff"}
$A$ бесконечно $\iff$ $\N \lesssim A$.
:::

::: {.theorem ref="thm:lec20:sum"}
Для конечных $A$, $B$ с $A \cap B = \varnothing$: $|A \cup B| = |A| + |B|$.

*Идея:* $h = f$ на $A$, $h = n + g$ на $B$.
:::

::: {.corollary ref="cor:lec20:union"}
Для конечных $A$, $B$: $|A \cup B| = |A| + |B| - |A \cap B|$.
:::

::: {.corollary ref="cor:lec20:union-le"}
$|A \cup B| \le |A| + |B|$.
:::

::: {.corollary ref="cor:lec20:proper"}
Если $B$ конечно и $A \subsetneq B$, то $|A| < |B|$.
:::

::: {.theorem ref="thm:lec20:product"}
$|A \times B| = |A| \cdot |B|$ для конечных $A$, $B$.

*Идея:* $h(x, y) = m f(x) + g(y)$ и единственность деления с остатком.
:::

::: {.corollary ref="cor:lec20:power"}
$|A^n| = |A|^n$.
:::

::: {.corollary ref="cor:lec20:functions"}
$|B^A| = |B|^{|A|}$ (с $0^0 = 1$).

*Идея:* $B^A \sim \mathbf{m}^{\mathbf{n}} \sim \mathbf{m}^n$.
:::

::: {.corollary ref="cor:lec20:powerset"}
$|\mathcal{P}(A)| = 2^{|A|}$.
:::

::: {.proposition ref="prop:lec20:image-le"}
Для конечного $A$ и $f\colon A \to B$: $|f[A]| \le |A|$.
:::

::: {.theorem ref="thm:lec20:inj-surj"}
Если $A$, $B$ конечны и $|A| = |B|$, то $f\colon A \to B$ инъективна $\iff$ сюръективна.

*Идея:* инъекция — образ равномощен $A$ и не может быть собственной частью $B$; если сюръекция склеивает $a \ne a'$, то $f[A \setminus \{a'\}] = B$: образ множества из $|A| - 1$ элементов имеет $|B| = |A|$ элементов — противоречие.
:::

# 21. Размещения и сочетания

::: {.definition ref="def:lec21:inj"}
**Обозначение** $\mathrm{Inj}(A, B)$ — множество всех инъекций из $A$ в $B$.
:::

::: {.lemma ref="lem:lec21:only-size"}
Если $A' \sim A$ и $B' \sim B$, то $\mathrm{Inj}(A', B') \sim \mathrm{Inj}(A, B)$.

*Идея:* $f \mapsto \psi \circ f \circ \varphi^{-1}$.
:::

::: {.definition ref="def:lec21:factorial"}
**Факториал**: $0! = 1$, $(n + 1)! = (n + 1) \cdot n!$.
:::

::: {.lemma ref="lem:lec21:inj-count"}
$|\mathrm{Inj}(\mathbf{m}, \mathbf{n})| = \frac{n!}{(n - m)!}$ при $m \le n$ и $0$ при $m > n$.

*Идея:* индукция по $m$; инъекции из $\mathbf{m + 1}$ делятся на $n$ равных групп по значению в точке $m$.
:::

::: {.definition ref="def:lec21:arrangement"}
**Размещение** длины $m$ — кортеж из попарно различных элементов.

$$A_n^m = |\mathrm{Inj}(\mathbf{m}, \mathbf{n})| = n(n - 1) \cdots (n - m + 1) = n^{(m)} \quad \text{при } m \le n,$$

$A_n^m = 0$ при $m > n$.
:::

::: {.definition ref="def:lec21:permutation"}
**Перестановка** множества $A$ — биекция $A \to A$.
:::

::: {.lemma ref="lem:lec21:perm-count"}
У $n$-элементного множества $n!$ перестановок.

*Идея:* инъекция $\mathbf{n} \to \mathbf{n}$ — биекция.
:::

::: {.definition ref="def:lec21:binomial"}
**Сочетание**:

- $\mathcal{P}_k(A)$ — $k$-элементные подмножества ($k$-сочетания) $A$;
- $C_n^k = |\mathcal{P}_k(\mathbf{n})|$ — число сочетаний из $n$ по $k$;
- $C_n^k = 0$ при $k > n$.

**Сочетание с повторениями** — выбор $m$ предметов из $n \ge 1$ видов с повторениями и без учета порядка; их $C_{n + m - 1}^m$ (шары и перегородки).
:::

::: {.lemma ref="lem:lec21:pascal"}
$C_{n + 1}^{k + 1} = C_n^{k + 1} + C_n^k$ для любых $n, k \in \N$.

*Идея:* делим подмножества $\mathbf{n + 1}$ по тому, содержат ли они $n$.
:::

::: {.lemma ref="lem:lec21:binom-formula"}
$C_n^k = \frac{n!}{k!\,(n - k)!}$ при $k \le n$.

*Идея:* индукция по $n$ через тождество Паскаля.
:::

::: {.lemma ref="lem:lec21:symmetry"}
$C_n^k = C_n^{n - k}$ при $0 \le k \le n$.

*Идея:* биекция $X \mapsto \mathbf{n} \setminus X$.
:::

::: {.theorem ref="thm:lec21:binomial"}
$(a + b)^n = \sum_{k = 0}^n C_n^k a^k b^{n - k}$ для $a, b \in \R$, $n \in \N$.

*Идея:* $(1 + x)^n$ индукцией с тождеством Паскаля, при $b \ne 0$ вынести $b^n$ и взять $x = a/b$. При $b = 0$ обе части равны $a^n$.
:::

# 22. Формула включений-исключений

::: {.theorem ref="thm:lec22:dependent"}
Если $P$ конечно, $S \subseteq P \times Q$ и каждое $S[\{x\}]$ конечно, $|S[\{x\}]| = f(x)$, то $S$ конечно и $|S| = \sum_{x \in P} f(x)$.

*Идея:* индукция по $|P|$ и правило суммы.
:::

::: {.corollary ref="cor:lec22:dependent-const"}
Если $|S[\{x\}]| = k$ для всех $x \in P$, то $|S| = |P| \cdot k$.
:::

::: {.definition ref="def:lec22:multinomial"}
**Мультиномиальный коэффициент**: при $a_1 + \dots + a_k = n$ (все $a_i \in \N$) $P(n; a_1, \dots, a_k) = \frac{n!}{a_1! \cdots a_k!}$.
:::

::: {.proposition ref="prop:lec22:multinomial-count"}
При $a_1 + \dots + a_k = n$ кортежей $(A_1, \dots, A_k)$ попарно непересекающихся множеств с $A_1 \cup \dots \cup A_k = \mathbf{n}$ и $|A_i| = a_i$ ровно $P(n; a_1, \dots, a_k)$.

Части *нумерованы* и могут быть пустыми; для ненумерованных частей ответ меньше только при повторении ненулевых размеров: разбить $6$ человек на три пары можно $15$ способами, а не $P(6; 2, 2, 2) = 90$.

*Идея:* индукция по $k$: $A_1$ выбирается $C_n^{a_1}$ способами, при любом выборе остальные части — такой же кортеж для $\mathbf{n} \setminus A_1$; правило зависимого произведения с постоянным числом вариантов.
:::

::: {.proposition ref="prop:lec22:multinomial-thm" status="без доказательства"}
Для $x_i \in \R$, $n \in \N$:
$$(x_1 + \dots + x_k)^n = \sum_{a_1 + \dots + a_k = n} P(n; a_1, \dots, a_k)\, x_1^{a_1} \cdots x_k^{a_k}.$$

Сумма — по всем $(a_1, \dots, a_k) \in \N^k$ с $a_1 + \dots + a_k = n$.
:::

::: {.lemma ref="lem:lec22:sum-indicator"}
$|B| = \sum_{x \in U} 1_B(x)$ для конечного $U$ и $B \subseteq U$.
:::

::: {.theorem ref="thm:lec22:incl-excl"}
Пусть $A_1, \dots, A_n \subseteq X$, $X$ конечно, $A_I = \bigcap_{i \in I} A_i$ при $I \ne \varnothing$, $A_{\varnothing} = X$. Тогда
$$|A_1 \cup \dots \cup A_n| = \sum_{\varnothing \ne I \subseteq \{1, \dots, n\}} (-1)^{|I| - 1} |A_I|.$$

*Идея:* сравнить вклад каждой точки через индикаторы; точка из $t \ge 1$ множеств учтена $\sum_{k \ge 1} (-1)^{k - 1} C_t^k = 1$ раз.
:::

::: {.corollary ref="cor:lec22:symmetric"}
Если $X$ конечно, $A_1, \dots, A_n \subseteq X$, $|A_I| = a_k$ для всех $I$ с $|I| = k$ и $a_0 = |X|$, то
$$|X \setminus (A_1 \cup \dots \cup A_n)| = \sum_{k = 0}^n (-1)^k C_n^k a_k.$$

*Идея:* наборов $I$ размера $k$ ровно $C_n^k$; вычесть формулу включений-исключений из $|X|$.
:::

::: {.proposition ref="prop:lec22:totient"}
$\varphi(m) = m \prod_{i} \bigl(1 - \frac{1}{p_i}\bigr)$ по всем простым делителям $p_i$ числа $m > 1$.

*Идея:* включения-исключения по свойствам «$p_i \mid x$» на $\mathbf{m}$.
:::

# 23. Порядки

::: {.definition ref="def:lec23:properties"}
**Рефлексивность**, **иррефлексивность**, **симметричность**, **антисимметричность**, **транзитивность**. Отношение $R$:

1. рефлексивно для $Z$: $\forall x \in Z\ xRx$;
2. иррефлексивно: $\forall x\ \neg xRx$;
3. симметрично: $xRy \Rightarrow yRx$;
4. антисимметрично: $xRy \wedge yRx \Rightarrow x = y$;
5. транзитивно: $xRy \wedge yRz \Rightarrow xRz$.
:::

::: {.lemma ref="lem:lec23:algebraic"}
Для $R \subseteq A^2$:

1. рефлексивно $\iff$ $\mathrm{id}_A \subseteq R$;
2. иррефлексивно $\iff$ $\mathrm{id}_A \cap R = \varnothing$;
3. симметрично $\iff$ $R = R^{-1}$;
4. антисимметрично $\iff$ $R \cap R^{-1} \subseteq \mathrm{id}_A$;
5. транзитивно $\iff$ $R \circ R \subseteq R$.
:::

::: {.definition ref="def:lec23:strict"}
**Строгий (частичный) порядок** — иррефлексивное транзитивное отношение; он асимметричен.
:::

::: {.definition ref="def:lec23:nonstrict"}
**Нестрогий (частичный) порядок** — рефлексивное антисимметричное транзитивное отношение.
:::

::: {.definition ref="def:lec23:poset"}
**Частично упорядоченное множество** (ч.у.м.) $(A, <)$ — множество с порядком; $(A, <, \le)$ — со строгой и нестрогой версиями.
:::

::: {.theorem ref="thm:lec23:strict-nonstrict"}
$\varphi(P) = P \cup \mathrm{id}_A$ и $\psi(Q) = Q \setminus \mathrm{id}_A$ — взаимно обратные биекции между строгими и нестрогими порядками на $A$.
:::

::: {.definition ref="def:lec23:maximal"}
**Максимальный** и **минимальный** элементы:

- $x \in B$ максимален в $B$, если $\forall y \in B\ \neg\, x < y$;
- минимален, если $\forall y \in B\ \neg\, y < x$.
:::

::: {.definition ref="def:lec23:greatest"}
**Наибольший** и **наименьший** элементы:

- $x \in B$ наибольший в $B$, если $\forall y \in B\ y \le x$;
- наименьший — если $\forall y \in B\ x \le y$.
:::

::: {.lemma ref="lem:lec23:greatest-unique"}
$\max B$ — множество максимальных элементов $B$. Если $x$ — наибольший в $B$, то $\max B = \{x\}$; наибольший элемент единствен.
:::

::: {.definition ref="def:lec23:bounds"}
**Верхние и нижние грани**:

- $B^{\triangle}$ — верхние грани $B$ (все $x$ с $y \le x$ при $y \in B$);
- $B^{\triangledown}$ — нижние.
:::

::: {.definition ref="def:lec23:sup"}
**Супремум и инфимум**: $\sup B$ — наименьший элемент $B^{\triangle}$, $\inf B$ — наибольший элемент $B^{\triangledown}$ (если существуют).
:::

::: {.definition ref="def:lec23:lattice"}
**Решетка** — ч.у.м., где у любых двух элементов есть $\sup$ и $\inf$; например $(\mathcal{P}(A), \subsetneq)$ и $(\N, \mid)$.
:::

::: {.definition ref="def:lec23:linear"}
**Линейный** порядок: порядок линеен, если $\forall x, y\ (x \le y \vee y \le x)$.
:::

::: {.definition ref="def:lec23:chain"}
**Цепь** — подмножество из попарно сравнимых элементов; антицепь — из попарно несравнимых различных.
:::

::: {.definition ref="def:lec23:isomorphism"}
**Изоморфизм ч.у.м.** — биекция $\alpha$ с $x <_A y \iff \alpha(x) <_B \alpha(y)$; запись $\mathcal{A} \cong \mathcal{B}$.
:::

::: {.lemma ref="lem:lec23:iso-equiv"}
$\cong$ рефлексивно, симметрично и транзитивно (через $\mathrm{id}$, $\alpha^{-1}$, $\beta \circ \alpha$).
:::

::: {.lemma ref="lem:lec23:iso-preserves"}
Изоморфизм $\alpha$:

1. сохраняет линейность;
2. $\max \alpha[X] = \alpha[\max X]$;
3. если $\sup X$ существует, то $\sup \alpha[X] = \alpha(\sup X)$.

Так же для минимумов и инфимумов.
:::

# 24. Эквивалентности и разбиения

::: {.definition ref="def:lec24:equivalence"}
**Эквивалентность** на $A$ — рефлексивное, симметричное и транзитивное отношение $E \subseteq A^2$. Равносильная запись: $\mathrm{id}_A \subseteq E$, $E = E^{-1}$, $E \circ E \subseteq E$.

Сравнимость по модулю как отношение: ${\equiv_m} = \{(x, y) \in \Z^2 \mid x \equiv y \pmod m\}$.
:::

::: {.definition ref="def:lec24:kernel"}
**Ядро** функции $f\colon A \to B$: $\ker f = \{(x, y) \in A^2 \mid f(x) = f(y)\}$ — эквивалентность на $A$; $\ker f = \mathrm{id}_A$ $\iff$ $f$ инъективна.
:::

::: {.proposition ref="prop:lec24:criterion"}
$R \subseteq A^2$ — эквивалентность $\iff$ $(R \circ R^{-1}) \cup \mathrm{id}_A = R$.

*Идея:* для эквивалентности $R \subseteq R \circ R \subseteq R$; обратно — обратить обе части равенства.
:::

::: {.definition ref="def:lec24:class"}
**Класс** $[x]_E = \{z \in A \mid xEz\} = E[\{x\}]$; фактор-множество $A/E = \{[x]_E \mid x \in A\}$.
:::

::: {.lemma ref="lem:lec24:classes"}
$x \in [x]_E$; $[x]_E \cap [y]_E \ne \varnothing \iff xEy \iff [x]_E = [y]_E$.
:::

::: {.proposition ref="prop:lec24:projection"}
- Проекция $p(x) = [x]_E$ — сюръекция $A \to A/E$ с $\ker p = E$.
- Для $f\colon A \to B$ отображение $[x]_{\ker f} \mapsto f(x)$ — биекция $A/\ker f \to f[A]$.

*Идея:* значение $f(x)$ не зависит от представителя класса.
:::

::: {.definition ref="def:lec24:partition"}
**Разбиение** $A$ — $\Sigma \subseteq \mathcal{P}(A)$ такое, что:

1. $\varnothing \notin \Sigma$;
2. $\bigcup \Sigma = A$;
3. $\sigma \cap \tau \ne \varnothing \Rightarrow \sigma = \tau$ для $\sigma, \tau \in \Sigma$.
:::

::: {.theorem ref="thm:lec24:eq-partitions"}
Отображения
$$\pi(E) = A/E, \qquad \varepsilon(\Sigma) = \{(x, y) \mid \exists \sigma \in \Sigma\ (x, y \in \sigma)\}$$
переводят эквивалентности в разбиения и обратно, и $\varepsilon(\pi(E)) = E$, $\pi(\varepsilon(\Sigma)) = \Sigma$.

*Идея:* класс $x$ относительно $\varepsilon(\Sigma)$ — единственная часть $\Sigma$, содержащая $x$.
:::

::: {.corollary ref="cor:lec24:bijection"}
$\pi\colon \mathrm{Eq}(A) \to \Pi(A)$ — биекция, $\varepsilon = \pi^{-1}$.
:::

::: {.proposition ref="prop:lec24:sum-classes"}
Для конечного $A$: $|A| = \sum_{\sigma \in A/E} |\sigma|$; если все классы из $k$ элементов, то $|A| = k \cdot |A/E|$.

*Идея:* правило зависимого произведения для пар (класс, его элемент).
:::

::: {.definition ref="def:lec24:bell"}
**Число Белла** $B_n$ — число разбиений (эквивалентностей) $n$-элементного множества: $1, 1, 2, 5, 15, 52, 203, \dots$
:::

::: {.theorem ref="thm:lec24:bell"}
$B_0 = 1$, $B_{n + 1} = \sum_{k = 0}^{n} C_n^k B_k$.

*Идея:* разбиение $\mathbf{n + 1}$ задается «попутчиками» $X' \subseteq \mathbf{n}$ элемента $n$ и разбиением $\mathbf{n} \setminus X'$; группируем по $k = |\mathbf{n} \setminus X'|$.
:::

::: {.definition ref="def:lec24:chain-partition"}
**Длина цепи (антицепи)** — число её элементов; разбиение на цепи (антицепи) — разбиение ч.у.м., все части которого цепи (антицепи).
:::

::: {.lemma ref="lem:lec24:antichain-le"}
В конечном ч.у.м. длина любой антицепи не больше числа частей любого разбиения на цепи.
:::

::: {.lemma ref="lem:lec24:min-max"}
В конечном ч.у.м. для любого $x$ есть минимальный $u \le x$ и максимальный $v \ge x$.

*Идея:* иначе строится цепочка $x_0 < \dots < x_n$ из $n + 1$ различных элементов.
:::

::: {.theorem ref="thm:lec24:dilworth"}
Если $D$ — антицепь наибольшей длины в конечном ч.у.м., то оно разбивается на $|D|$ цепей.

*Идея:* индукция по $|A|$; удаляем $m \le M$ (минимальный и максимальный). Если наибольшая длина антицепи уменьшилась, к разбиению остатка добавляем цепь $\{m, M\}$. Иначе выбираем в остатке антицепь $D$ наибольшей длины, режем по ней $A$ на $A^-$ и $A^+$ и склеиваем цепи через элементы $D$.
:::

::: {.corollary ref="cor:lec24:dilworth-minmax"}
Наибольшая длина антицепи = наименьшее число цепей в разбиении на цепи.
:::

::: {.corollary ref="cor:lec24:long-chain"}
Если $|A| > nm$, то в конечном ч.у.м. есть антицепь длины $n + 1$ или цепь длины $m + 1$.
:::

::: {.theorem ref="thm:lec24:erdos-szekeres"}
Последовательность из $nm + 1$ попарно различных чисел содержит возрастающую подпоследовательность длины $m + 1$ или убывающую подпоследовательность длины $n + 1$.

*Идея:* порядок $(i, a_i) \prec (j, a_j) \iff i < j \wedge a_i < a_j$, цепи — возрастающие, антицепи — убывающие подпоследовательности.
:::

::: {.theorem ref="thm:lec24:mirsky"}
Наибольшая длина цепи конечного ч.у.м. = наименьшее число антицепей в разбиении на антицепи.

*Идея:* $\min A$ — антицепь, пересекающая каждую самую длинную цепь; снимаем её и применяем индукцию.
:::

# 25. Графы

::: {.definition ref="def:lec25:graph"}
**Граф** $G = (V, E)$: $V$ — конечное непустое множество вершин, $E \subseteq V^2$ — симметричное иррефлексивное отношение смежности.
:::

::: {.definition ref="def:lec25:edge"}
**Ребро** $xy = \{x, y\}$ — пара смежных вершин.

- **Порядок** — $|V|$.
- **Размер** — число ребер ($= |E|/2$).
- **$(n, m)$-граф** — порядка $n$ и размера $m$.
:::

::: {.lemma ref="lem:lec25:nm"}
$(n, m)$-граф существует $\iff$ $m \le C_n^2$ ($n \ge 1$).

*Идея:* рёбра — двухэлементные подмножества; пример — $K_n$ без $C_n^2 - m$ ребер.
:::

::: {.definition ref="def:lec25:degree"}
**Степень вершины**:

- $N_G(x) = \{y \mid xEy\}$ — окрестность;
- $d_G(x) = |N_G(x)|$ — степень, $0 \le d(x) \le n - 1$;
- степенная последовательность — степени по невозрастанию.
:::

::: {.lemma ref="lem:lec25:handshake"}
$\sum_{v \in V} d(v) = 2m$.

*Идея:* правило зависимого произведения для $E \subseteq V \times V$ с $E[\{v\}] = N(v)$.
:::

::: {.corollary ref="cor:lec25:odd"}
Число вершин нечетной степени четно.
:::

::: {.definition ref="def:lec25:iso"}
**Изоморфизм графов** — биекция $\varphi\colon V \to V'$ с $xEy \iff \varphi(x) E' \varphi(y)$; $G \cong G'$.
:::

::: {.lemma ref="lem:lec25:iso-equiv"}
$\cong$ рефлексивно, симметрично и транзитивно (через $\mathrm{id}$, $\varphi^{-1}$, $\psi \circ \varphi$).
:::

::: {.lemma ref="lem:lec25:invariants"}
У изоморфных графов одинаковы порядок, размер и степенная последовательность.

*Идея:* $N_H(\varphi(v)) = \varphi[N_G(v)]$.
:::

::: {.definition ref="def:lec25:subgraph"}
**Подграф** графа $G = (V, E)$ — граф $G' = (V', E')$, у которого $V' \subseteq V$, $E' \subseteq E$; порожденный множеством $V'$ подграф: $E' = E \cap (V' \times V')$.
:::

::: {.definition ref="def:lec25:complement"}
**Дополнение** $\overline{G} = (V, (V^2 \setminus \mathrm{id}_V) \setminus E)$; самодополнительный граф — $G \cong \overline{G}$.
:::

::: {.proposition ref="prop:lec25:complement-size"}
Дополнение $(n, m)$-графа — $(n, C_n^2 - m)$-граф.
:::

::: {.definition ref="def:lec25:path"}
**Путь** $v_1 \dots v_n$ — соседние вершины смежны.

- **Длина** — $n - 1$ (число ребер).
- **Простой путь** — без повторов вершин.
:::

::: {.lemma ref="lem:lec25:simple-path"}
Кратчайший путь из $x$ в $y$ прост.

*Идея:* иначе выбрасываем кусок между двумя вхождениями одной вершины.
:::

::: {.definition ref="def:lec25:cycle"}
**Цикл** — путь $v_1 \dots v_n v_1$ ($n \ge 1$) с попарно различными ребрами (в нём не меньше трех ребер); простой — без повторов вершин $v_1, \dots, v_n$.
:::

::: {.lemma ref="lem:lec25:conn-equiv"}
Соединенность путем $\sim_G$ — эквивалентность на $V$.
:::

::: {.definition ref="def:lec25:component"}
**Компоненты связности** — классы $\sim_G$; граф связен, если компонента одна.
:::

::: {.proposition ref="prop:lec25:iso-components"}
Изоморфизм переводит компоненты в компоненты; у изоморфных графов одинаковое число компонент.
:::

::: {.lemma ref="lem:lec25:edge-removal"}
Удаление ребра $xy$ связного графа:

1. если $xy$ на цикле, граф остается связным;
2. если нет, компонент ровно две — $[x]$ и $[y]$.

*Идея:*

1. Объезд по остатку цикла.
2. Кратчайший путь до ближайшей из $x$, $y$ не проходит по $xy$, а общая компонента дала бы цикл.
:::

::: {.corollary ref="cor:lec25:components-removal"}
Удаление ребра на цикле сохраняет число компонент $k$, удаление моста дает $k + 1$.
:::

::: {.lemma ref="lem:lec25:connected-edges"}
В связном $(n, m)$-графе $m \ge n - 1$.

*Идея:* индукция по $m$ с удалением ребра.
:::

::: {.definition ref="def:lec25:min-connected"}
**Минимально связный граф** — связный, теряющий связность при удалении любого ребра.
:::

::: {.lemma ref="lem:lec25:min-connected-edges"}
В минимально связном $(n, m)$-графе $m = n - 1$.

*Идея:* удаление ребра дает две минимально связные компоненты, к ним — индукция.
:::

# 26. Деревья и раскраски

::: {.definition ref="def:lec26:tree"}
**Дерево** — связный ацикличный граф; лес — ацикличный граф (его компоненты — деревья).
:::

::: {.theorem ref="thm:lec26:tree-equiv"}
Для $(n, m)$-графа следующие условия равносильны:

1. граф — дерево;
2. граф минимально связен;
3. граф связен и $m = n - 1$;
4. любые две вершины соединены единственным простым путем.

*Идея:* леммы об удалении ребра и о числе ребер; у двух различных простых путей с общими концами берем участки от первого расхождения до первой новой встречи и склеиваем их в простой цикл.
:::

::: {.corollary ref="cor:lec26:forest"}
В лесу с $n$ вершинами и $k$ компонентами $n - k$ ребер; граф — дерево $\iff$ ацикличен и $m = n - 1$.
:::

::: {.proposition ref="prop:lec26:leaves"}
В дереве с $n \ge 2$ вершинами не меньше двух листьев; удаление листа оставляет дерево.

*Идея:* концы самого длинного простого пути.
:::

::: {.definition ref="def:lec26:spanning-tree"}
**Остовное дерево** графа $G = (V, E)$ — дерево $(V, E')$ с $E' \subseteq E$.
:::

::: {.theorem ref="thm:lec26:spanning"}
У каждого связного графа есть остовное дерево.

*Идея:* удаляем рёбра, лежащие на циклах (индукция по $m$).
:::

::: {.definition ref="def:lec26:bipartite"}
**Двудольный граф** — вершины разбиваются на две непустые доли без ребер внутри долей.

- **$k$-дольный** — на $k$ долей.
- $K_{a, b}$ — **полный двудольный граф**.
:::

::: {.definition ref="def:lec26:coloring"}
**Раскраска** в $k$ цветов — $c\colon V \to \mathbf{k}$ с $c(x) \ne c(y)$ для смежных $x$, $y$.
:::

::: {.definition ref="def:lec26:distance"}
**Расстояние** $d(x, y)$ между вершинами одной компоненты — длина кратчайшего пути из $x$ в $y$.
:::

::: {.theorem ref="thm:lec26:bipartite-criterion"}
Для графа с $|V| \ge 2$ следующие условия равносильны:

1. граф двудольный;
2. нет циклов нечетной длины;
3. нет простых циклов нечетной длины.

*Идея:* в каждой компоненте выбираем вершину и делим вершины по четности расстояния до неё. Смежные вершины одной четности дают простой нечетный цикл. В $O_n$ одну вершину выделяем в отдельную долю.
:::

::: {.proposition ref="prop:lec26:two-colorings"}
У графа с $k$ компонентами, раскрашиваемого в два цвета, ровно $2^k$ таких раскрасок; у дерева — две.

*Идея:* в связном графе цвет одной вершины определяет все.
:::

::: {.lemma ref="lem:lec26:bipartite-handshake"}
В двудольном $(n, m)$-графе с долями $V_1$, $V_2$: $\sum_{v \in V_1} d(v) = \sum_{v \in V_2} d(v) = m$.
:::

# 27. Паросочетания, орграфы и турниры

::: {.definition ref="def:lec27:matching"}
**Паросочетание** в графе — множество ребер, никакие два из которых не имеют общей вершины; его размер — число ребер.
:::

::: {.lemma ref="lem:lec27:matching-injection"}
В двудольном графе с долями $W$, $U$ паросочетание, содержащее все вершины $W$, существует тогда и только тогда, когда есть инъекция $f\colon W \to U$ с $x E f(x)$ для всех $x \in W$.
:::

::: {.theorem ref="thm:lec27:hall"}
В двудольном графе с долями $W$, $U$ паросочетание, содержащее все вершины $W$, существует тогда и только тогда, когда $|E[S]| \ge |S|$ для всех $S \subseteq W$ (условие Холла).

*Идея:* необходимость — образ $S$ при инъекции лежит в $E[S]$. Достаточность — сильная индукция по $|W|$: если $|E[S]| > |S|$ для всех непустых собственных $S$, берем любое ребро $xy$ и удаляем $x$, $y$; если $|E[S_0]| = |S_0|$, решаем отдельно для $S_0$ с $E[S_0]$ и для остальных вершин без $E[S_0]$.
:::

::: {.proposition ref="prop:lec27:hall-relation"}
Для конечных $W$, $U$ и $E \subseteq W \times U$ (в том числе при $W = \varnothing$) инъекция $f\colon W \to U$ с $x E f(x)$ существует тогда и только тогда, когда $|E[S]| \ge |S|$ для всех $S \subseteq W$.
:::

::: {.definition ref="def:lec27:transversal"}
**Трансверсаль** кортежа $(X_0, \dots, X_{m - 1})$ конечных подмножеств $Q$ — инъекция $t\colon \mathbf{m} \to Q$ с $t(i) \in X_i$ (система различных представителей).
:::

::: {.corollary ref="cor:lec27:transversal"}
Для конечного $Q$ трансверсаль существует тогда и только тогда, когда $\bigl|\bigcup_{i \in S} X_i\bigr| \ge |S|$ для всех $S \subseteq \mathbf{m}$.

*Идея:* отношение «$i$ — $y$, если $y \in X_i$» и теорема Холла для отношений.
:::

::: {.definition ref="def:lec27:cover"}
**Вершинное покрытие** — множество вершин, содержащее хотя бы один конец каждого ребра.

- $\mu(G)$ — наибольший размер паросочетания;
- $c(G)$ — наименьшее число вершин покрытия.
:::

::: {.lemma ref="lem:lec27:mu-le-c"}
Любое паросочетание не больше любого вершинного покрытия; $\mu(G) \le c(G)$.

*Идея:* у каждого ребра паросочетания свой конец в покрытии.
:::

::: {.theorem ref="thm:lec27:konig"}
Если $G$ двудолен, то $\mu(G) = c(G)$.

*Идея:* для наименьшего покрытия $C$ часть $C \cap W$ сочетается с $U \setminus C$, а $C \cap U$ — с $W \setminus C$; условие Холла следует из того, что $C$ нельзя уменьшить заменой $S \subseteq C \cap W$ или $S \subseteq C \cap U$ на соседей $S$ вне $C$.
:::

::: {.definition ref="def:lec27:digraph"}
**Ориентированный граф** — пара $(V, E)$: $V$ конечно и непусто, $E \subseteq V^2$ — любое отношение (петли разрешены).

- $N^+(x) = E[\{x\}]$, $d^+(x) = |N^+(x)|$ — **полустепень исхода**;
- $N^-(x) = E^{-1}[\{x\}]$, $d^-(x) = |N^-(x)|$ — **полустепень захода**.
:::

::: {.lemma ref="lem:lec27:digraph-handshake"}
$\sum_{v \in V} d^+(v) = \sum_{v \in V} d^-(v) = |E|$.
:::

::: {.definition ref="def:lec27:directed-path"}
**Путь** в орграфе — $v_1 \dots v_n$ с $v_i E v_{i + 1}$; **ориентированный цикл** — путь $v_1 \dots v_k v_1$, $k \ge 1$, с попарно различными $v_1, \dots, v_k$.
:::

::: {.definition ref="def:lec27:tournament"}
**Турнир** — орграф без петель, в котором для любых различных $x$, $y$ есть ровно одна из стрелок $(x, y)$, $(y, x)$.
:::

::: {.proposition ref="prop:lec27:king"}
В любом турнире есть вершина, из которой в любую другую ведет путь длины не больше $2$; такова любая вершина с наибольшей полустепенью исхода.

*Идея:* если $y$ недостижима за два шага, то $y$ бьет $x$ и всех, кого бьет $x$, и $d^+(y) > d^+(x)$.
:::

# 28. Операторы на последовательностях

::: {.definition ref="def:lec28:seq"}
**Последовательность** — функция $\N \to \R$, $\vec a = (a_0, a_1, a_2, \dots)$; $\mathrm{Seq} = \R^{\N}$. Сложение и умножение на число почленные, и $\mathrm{Seq}$ — векторное пространство над $\R$.
:::

::: {.definition ref="def:lec28:subspace"}
**Подпространство** — множество $L \subseteq \mathrm{Seq}$, которое содержит $\vec 0$ и замкнуто относительно сложения и умножения на число.
:::

::: {.definition ref="def:lec28:linear"}
**Линейный оператор** — функция $F\colon \mathrm{Seq} \to \mathrm{Seq}$ с $F(\alpha \vec a + \beta \vec b) = \alpha F(\vec a) + \beta F(\vec b)$ для всех $\alpha, \beta \in \R$ и $\vec a, \vec b \in \mathrm{Seq}$; множество таких операторов — $\mathcal{L}$. Запись $F a_n$ означает $n$-й член последовательности $F(\vec a)$.
:::

::: {.definition ref="def:lec28:basic"}
**Основные операторы:**

1. умножение на число: $\alpha a_n = \alpha \cdot a_n$ ($1$ — тождественный оператор);
2. сдвиг: $S a_n = a_{n+1}$;
3. разность: $\Delta a_n = a_{n+1} - a_n$;
4. частичная сумма: $\Sigma a_n = \sum_{k=0}^{n-1} a_k$, в частности $\Sigma a_0 = 0$;
5. умножение на номер: $X a_n = n a_n$.
:::

::: {.lemma ref="lem:lec28:basic-linear"}
Операторы $\alpha$, $S$, $\Delta$, $\Sigma$, $X$ линейны.
:::

::: {.definition ref="def:lec28:kernel"}
**Ядро** линейного оператора — $\ker F = \{\vec a \mid F(\vec a) = \vec 0\}$.
:::

::: {.lemma ref="lem:lec28:kernel-subspace"}
Ядро линейного оператора — подпространство.
:::

::: {.proposition ref="prop:lec28:kernels"}
$\ker S = \{(c, 0, 0, \dots) \mid c \in \R\}$, $\ker \Delta$ — постоянные последовательности, $\ker \Sigma = \{\vec 0\}$.
:::

::: {.definition ref="def:lec28:operations"}
**Сумма и произведение операторов:** $(F + G)(\vec a) = F(\vec a) + G(\vec a)$, $FG = F \circ G$ (первым действует $G$); $F^0 = 1$, $F^{k+1} = F^k F$. Например, $\Delta = S - 1$ и $S^t a_n = a_{n+t}$.
:::

::: {.lemma ref="lem:lec28:closed"}
Сумма и произведение линейных операторов линейны.
:::

::: {.proposition ref="prop:lec28:ring"}
Для $F, G, H \in \mathcal{L}$:

1. сложение ассоциативно и коммутативно, $F + 0 = F$, $F + (-1)F = 0$;
2. $(FG)H = F(GH)$, $1 \cdot F = F \cdot 1 = F$;
3. $(F + G)H = FH + GH$ и $H(F + G) = HF + HG$ (здесь нужна линейность $H$).
:::

::: {.lemma ref="lem:lec28:scalar"}
Для $\alpha \in \R$ и $F \in \mathcal{L}$ выполнено $\alpha F = F \alpha$.
:::

::: {.definition ref="def:lec28:commute"}
**Перестановочные операторы** — операторы $F$ и $G$ с $FG = GF$. Не все операторы перестановочны: $SX - XS = S$.
:::

::: {.lemma ref="lem:lec28:commute-powers"}
Если $F, G \in \mathcal{L}$ и $FG = GF$, то $F^k G^m = G^m F^k$ при всех $k, m \in \N$.
:::

::: {.lemma ref="lem:lec28:table"}
Для $c, \alpha \in \R$ и $m \in \N_+$:

1. $\Delta c = 0$, где слева $c$ — постоянная последовательность;
2. $\Delta \alpha^n = (\alpha - 1) \alpha^n$;
3. $\Delta n^{(m)} = m\, n^{(m-1)}$, где $n^{(m)} = n(n - 1) \cdots (n - m + 1)$, $n^{(0)} = 1$.
:::

::: {.lemma ref="lem:lec28:leibniz"}
$\Delta(a_n b_n) = a_n \Delta b_n + b_{n+1} \Delta a_n$.
:::

::: {.theorem ref="thm:lec28:main"}
Для любой $\vec a$ и $n \in \N$:

1. $\Delta \Sigma a_n = a_n$, то есть $\Delta \Sigma = 1$;
2. $\Sigma \Delta a_n = a_n - a_0$.

*Идея:* первое — разность двух соседних частичных сумм; второе — индукция по $n$.
:::

::: {.corollary ref="cor:lec28:summation"}
Если $\Delta \vec b = \vec a$, то $\sum_{k=0}^{n-1} a_k = b_n - b_0$ и $\sum_{k=m}^{n-1} a_k = b_n - b_m$ при $m \le n$. Все такие $\vec b$ — это $\Sigma \vec a$ плюс постоянная последовательность, и только они. В частности, $\sum_{k=0}^{n-1} k^{(m)} = \frac{n^{(m+1)}}{m + 1}$ при $m \in \N$.
:::

::: {.theorem ref="thm:lec28:binomial"}
Если $F, G \in \mathcal{L}$ и $FG = GF$, то для всех $n \in \N$
$$(F + G)^n = \sum_{k=0}^{n} C_n^k F^k G^{n-k}.$$

*Идея:* индукция по $n$ с тождеством Паскаля, как для чисел; перестановочность нужна, чтобы переставить $G^{n-k}$ и $F$.
:::

::: {.corollary ref="cor:lec28:binomial-scalar"}
$(\alpha F + \beta)^n = \sum_{k=0}^{n} C_n^k \alpha^k \beta^{n-k} F^k$ для всех $\alpha, \beta \in \R$, $F \in \mathcal{L}$ и $n \in \N$.
:::

::: {.corollary ref="cor:lec28:higher"}
Для $t, n \in \N$
$$\Delta^t a_n = \sum_{k=0}^{t} (-1)^{t-k} C_t^k a_{n+k}, \qquad a_{n+t} = \sum_{k=0}^{t} C_t^k \Delta^k a_n.$$

*Идея:* $\Delta^t = (S - 1)^t$ и $S^t = (\Delta + 1)^t$ — бином для перестановочных $S$ и $1$.
:::

# 29. Формула Тейлора, многочлены и суммы

::: {.definition ref="def:lec29:gen-binom"}
**Обобщенный биномиальный коэффициент** — $C_x^j = \frac{x^{(j)}}{j!}$ для $x \in \R$, $j \in \N$. При натуральном $x$ это число сочетаний (и $0$ при $j > x$); $\Delta C_n^j = C_n^{j-1}$ при $j \ge 1$.
:::

::: {.theorem ref="thm:lec29:taylor"}
Для любой $\vec a$ и $k, n \in \N$
$$a_{k+n} = \sum_{j=0}^{n} \Delta^j a_k \cdot \frac{n^{(j)}}{j!}.$$

*Идея:* это формула $a_{k+n} = \sum_j C_n^j \Delta^j a_k$, где $C_n^j = \frac{n^{(j)}}{j!}$.
:::

::: {.theorem ref="thm:lec29:poly-diff"}
Если $p$ — многочлен степени $m \ge 1$ со старшим коэффициентом $\alpha$, то $p(x + 1) - p(x)$ — многочлен степени $m - 1$ со старшим коэффициентом $m\alpha$.

*Идея:* по биному Ньютона $(x + 1)^j - x^j$ равно $j x^{j-1}$ плюс члены меньшей степени.
:::

::: {.corollary ref="cor:lec29:poly-zero"}
Если $p$ — многочлен степени $m$, то $\Delta^m p$ — ненулевая постоянная. Для любого многочлена степени не выше $m$, включая нулевой, $\Delta^{m+1} p = 0$.
:::

::: {.theorem ref="thm:lec29:poly-kernel"}
Последовательность $\vec a$ задается многочленом степени не выше $m$ тогда и только тогда, когда $\Delta^{m+1} \vec a = \vec 0$. При этом
$$a_n = \sum_{j=0}^{m} \Delta^j a_0 \cdot \frac{n^{(j)}}{j!}.$$

*Идея:* в одну сторону — следствие о высоких разностях; в другую — формула Тейлора при $k = 0$, в которой разности порядка больше $m$ нулевые.
:::

::: {.theorem ref="thm:lec29:sum-taylor"}
Для любой $\vec a$ и $n \in \N$
$$\Sigma a_n = \sum_{j=0}^{n-1} \Delta^j a_0 \cdot \frac{n^{(j+1)}}{(j + 1)!}.$$

*Идея:* формула Тейлора для $\Sigma \vec a$, у которой $\Sigma a_0 = 0$ и $\Delta^{j+1} \Sigma = \Delta^j$.
:::

::: {.corollary ref="cor:lec29:poly-sum"}
Для многочлена $p$ степени не выше $m$
$$\sum_{k=0}^{n-1} p(k) = \sum_{j=0}^{m} \Delta^j p(0) \cdot C_n^{j+1}.$$
:::

::: {.theorem ref="thm:lec29:parts"}
$$\sum_{k=0}^{n-1} a_k \Delta b_k = a_n b_n - a_0 b_0 - \sum_{k=0}^{n-1} b_{k+1} \Delta a_k.$$

*Идея:* применить $\Sigma$ к правилу Лейбница $\Delta(a_n b_n) = a_n \Delta b_n + b_{n+1} \Delta a_n$.
:::

::: {.definition ref="def:lec29:neg-power"}
**Отрицательная убывающая степень** — $x^{(-m)} = \frac{1}{x (x + 1) \cdots (x + m - 1)}$ при $m \in \N_+$ и $x \notin \{0, -1, \dots, -(m - 1)\}$. Это не $\frac{1}{x^{(m)}}$ (кроме $m = 1$).
:::

::: {.lemma ref="lem:lec29:neg-diff"}
Для $m \in \N_+$ и $c > 0$: $\Delta (n + c)^{(-m)} = -m\, (n + c)^{(-m-1)}$.
:::

::: {.corollary ref="cor:lec29:neg-sum"}
Для $m \ge 2$ и $c > 0$
$$\sum_{k=0}^{n-1} (k + c)^{(-m)} = \frac{c^{(1-m)} - (n + c)^{(1-m)}}{m - 1}.$$
При $m = 1$ правило неприменимо: в формуле было бы деление на $m - 1 = 0$.
:::

::: {.theorem ref="thm:lec29:interpolation"}
Для чисел $y_0, \dots, y_m$ с левым краем таблицы разностей $d_0, \dots, d_m$:

1. многочлен $p(x) = \sum_{j=0}^{m} d_j C_x^j$ имеет степень не выше $m$ и $p(i) = y_i$ при $i \le m$;
2. любой многочлен $q$ степени не выше $m$ с $q(i) = y_i$ при $i \le m$ совпадает с $p$ во всех натуральных точках.

*Идея:* существование — формула $a_t = \sum_j C_t^j \Delta^j a_0$; единственность — разность $q - p$ имеет нулевой левый край таблицы.
:::
