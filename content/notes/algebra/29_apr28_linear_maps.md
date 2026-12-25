---
course: algebra
lecture: 29
date: 2027-04-28
title: Линейные отображения и операторы. Матрица отображения, замена базиса, ядро и образ
---

# Контекст

Две прошлые лекции были о функциях, которые сопоставляют векторам числа: билинейных и квадратичных формах. Их матрицы при замене базиса меняются по правилу $T^T A T$, и закон инерции [-@thm:lec28:inertia] выделил то, что от базиса не зависит. Отображения между пространствами в курсе уже встречались: координатный изоморфизм [-@prop:lec25:coordinate-map], проекция на подпространство параллельно дополнению [-@def:lec27:projection], умножение столбца на матрицу.

Сегодня у них появится общее имя: линейные отображения. Каждое такое отображение конечномерных пространств в выбранных базисах записывается матрицей, и действие сводится к умножению на нее. Выясним, как эта матрица меняется при замене базиса (правило будет другим, чем у квадратичных форм), и введем ядро и образ отображения. Главный результат лекции — формула $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V_1$.

# После прочтения ты сможешь

- проверять, является ли отображение линейным;
- находить матрицу линейного отображения в заданной паре базисов и по ней координаты образа вектора;
- находить матрицу линейного оператора, заданного образами векторов некоторого базиса;
- пересчитывать матрицу линейного оператора при замене базиса;
- пересчитывать матрицу линейного отображения при замене базисов в обоих пространствах;
- находить базисы ядра и образа линейного отображения по его матрице;
- решать с помощью формулы $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V_1$, существует ли оператор с заданными ядром и образом, и строить его.

# Теория

Всюду дальше $V_1$, $V_2$, $V$ — линейные пространства над одним и тем же полем $F$. Где нужна конечномерность, это сказано явно.

## Линейные отображения {#sec:lec29:maps}

Три отображения, которые уже встречались:

- координатный изоморфизм $V \to F^n$, $x \mapsto X$, переводит сумму векторов в сумму столбцов координат и $\lambda x$ в $\lambda X$ [-@prop:lec25:coordinate-map];
- проекция $\operatorname{Pr}_{H_1}$ при $V = H_1 \oplus H_2$ тоже сохраняет сумму и умножение на скаляр (это проверено сразу после определения [-@def:lec27:projection]);
- умножение на матрицу $A \in M_{m \times n}(F)$, то есть $F^n \to F^m$, $X \mapsto AX$, сохраняет операции по свойствам умножения матриц: $A(X + Y) = AX + AY$, $A(\lambda X) = \lambda (AX)$.

Устроены они по-разному, но все три согласованы с обеими операциями линейного пространства.

::: {.definition #def:lec29:linear-map title="линейное отображение"}
Отображение $\varphi\colon V_1 \to V_2$ называется *линейным*, если

1. $\varphi(x + y) = \varphi(x) + \varphi(y)$ для всех $x, y \in V_1$;
2. $\varphi(\alpha x) = \alpha \varphi(x)$ для всех $x \in V_1$, $\alpha \in F$.

Множество всех линейных отображений из $V_1$ в $V_2$ обозначается $\operatorname{Hom}(V_1, V_2)$.
:::

Оба условия вместе равносильны одному: $\varphi(\alpha x + \beta y) = \alpha \varphi(x) + \beta \varphi(y)$ для всех $x, y \in V_1$, $\alpha, \beta \in F$. В одну сторону: $\varphi(\alpha x + \beta y) = \varphi(\alpha x) + \varphi(\beta y) = \alpha \varphi(x) + \beta \varphi(y)$. В другую: при $\alpha = \beta = 1$ получается условие 1, при $\beta = 0$ — условие 2 (здесь нужно $\varphi(0) = 0$, это следует из условия 1: $\varphi(0) = \varphi(0 + 0) = 2\varphi(0)$).

Если забыть об умножении на скаляр, линейное отображение — гомоморфизм групп $(V_1, +) \to (V_2, +)$ [-@def:lec16:homomorphism]. Поэтому линейное отображение называют еще *гомоморфизмом линейных пространств*, отсюда обозначение $\operatorname{Hom}$.

::: {.definition #def:lec29:operator title="линейный оператор"}
Линейное отображение $\varphi\colon V \to V$ пространства в себя называется *линейным оператором* (*линейным преобразованием*) пространства $V$.
:::

Оба условия определения нужны, и ни одно не следует из другого.

- *Без условия 1.* Отображение $\varphi\colon \R^2 \to \R$, $\varphi(x_1, x_2) = \sqrt[3]{x_1^3 + x_2^3}$, удовлетворяет условию 2: $\sqrt[3]{(\alpha x_1)^3 + (\alpha x_2)^3} = \alpha \sqrt[3]{x_1^3 + x_2^3}$. Но $\varphi(1, 0) + \varphi(0, 1) = 2$, а $\varphi(1, 1) = \sqrt[3]{2}$.
- *Без условия 2.* Возьмем $\mathbb C$ как линейное пространство над полем $\mathbb C$ и $\varphi(z) = \bar z$. Сопряжение суммы — сумма сопряженных, условие 1 выполнено. Но $\varphi(i \cdot 1) = -i$, а $i \varphi(1) = i$.

Над $\R$ то же сопряжение $\mathbb C \to \mathbb C$ линейно: для вещественного $\alpha$ верно $\overline{\alpha z} = \alpha \bar z$. Линейность зависит от того, над каким полем рассматривается пространство.

::: {.example #ex:lec29:maps title="линейные отображения и операторы"}
- (а) $\varphi\colon \R^3 \to \R^2$, $\varphi(x) = (x_1 + 2 x_2, \, x_2 - x_3)^T$, линейно: это умножение на матрицу $\begin{pmatrix} 1 & 2 & 0 \\ 0 & 1 & -1 \end{pmatrix}$.
- (б) Дифференцирование $D\colon \R_n[x] \to \R_n[x]$, $D f = f'$, — линейный оператор: $(f + g)' = f' + g'$ и $(\alpha f)' = \alpha f'$.
- (в) Поворот плоскости $V_2$ на угол $\alpha$ вокруг начала координат — линейный оператор. Параллелограмм, построенный на векторах $\vec x$ и $\vec y$, при повороте переходит в параллелограмм на повернутых векторах, поэтому повернутая диагональ $\vec x + \vec y$ — сумма повернутых векторов. Поворот сохраняет длины и направления относительно друг друга, поэтому $\lambda \vec x$ переходит в $\lambda$, умноженное на повернутый $\vec x$.
- (г) Нулевое отображение $x \mapsto 0$ и тождественный оператор $\Id_V$ линейны.
:::

::: {.remark #rem:lec29:shift tag="частое заблуждение"}
«*Отображение $x \mapsto x + a$ — простейшее линейное: оно же задается формулой первой степени*». Нет: при $a \ne 0$ сдвиг не линеен, потому что $0 \mapsto a \ne 0$, а у линейного отображения $\varphi(0) = 0$. Слово «линейный» здесь значит «сохраняет линейные комбинации». Так же нелинейно $\varphi(x_1, x_2) = (x_1 + 1, x_2)$: свободного члена в формулах быть не должно. Проверка $\varphi(0) = 0$ — самый быстрый способ отбросить кандидата, но ее одной мало: $\varphi(x_1, x_2) = x_1 x_2$ переводит ноль в ноль и все равно нелинейно, так как $\varphi(2 \cdot (1, 1)) = 4 \ne 2 \varphi(1, 1)$.
:::

::: {.proposition #prop:lec29:combinations title="образ линейной комбинации"}
Если $\varphi\colon V_1 \to V_2$ линейно, то $\varphi(0) = 0$, $\varphi(-x) = -\varphi(x)$ и
$$\varphi(\lambda_1 x_1 + \ldots + \lambda_k x_k) = \lambda_1 \varphi(x_1) + \ldots + \lambda_k \varphi(x_k)$$
для любых $x_1, \ldots, x_k \in V_1$, $\lambda_1, \ldots, \lambda_k \in F$.
:::

::: proof
$\varphi(0) = \varphi(0 \cdot 0) = 0 \cdot \varphi(0) = 0$ и $\varphi(-x) = \varphi((-1) x) = -\varphi(x)$. Формула для комбинации доказывается индукцией по $k$: при $k = 1$ это условие 2, а переход — условие 1 для векторов $\lambda_1 x_1 + \ldots + \lambda_{k-1} x_{k-1}$ и $\lambda_k x_k$.
:::

## Отображение задается образами базиса {#sec:lec29:basis-images}

По формуле для комбинации линейное отображение конечномерного пространства известно целиком, если известны образы векторов базиса: $\varphi(x_1 e_1 + \ldots + x_n e_n) = x_1 \varphi(e_1) + \ldots + x_n \varphi(e_n)$. Образы базиса при этом можно выбрать как угодно.

::: {.theorem #thm:lec29:basis-images title="линейное отображение по образам базиса"}
Пусть $\mathfrak e = (e_1, \ldots, e_n)$ — базис $V_1$ и $w_1, \ldots, w_n \in V_2$ — любые векторы, не обязательно различные и не обязательно независимые. Тогда существует ровно одно линейное отображение $\varphi\colon V_1 \to V_2$, для которого $\varphi(e_j) = w_j$ при всех $j = 1, \ldots, n$.
:::

::: proof
*Идея:* значение на любом векторе обязано быть той же комбинацией образов, что и сам вектор — комбинацией базиса; эта формула и задает отображение.

*Единственность.* Если $\varphi$ и $\psi$ линейны и совпадают на $e_1, \ldots, e_n$, то для $x = x_1 e_1 + \ldots + x_n e_n$ по утверждению [-@prop:lec29:combinations]
$$\varphi(x) = x_1 w_1 + \ldots + x_n w_n = \psi(x).$$

*Существование.* Каждый $x \in V_1$ раскладывается по базису единственным образом [-@thm:lec25:coordinates], поэтому формула $\varphi(x_1 e_1 + \ldots + x_n e_n) = x_1 w_1 + \ldots + x_n w_n$ корректно задает отображение. При $x = e_j$ координаты — единица на месте $j$ и нули, поэтому $\varphi(e_j) = w_j$. Линейность: при сложении векторов их координаты складываются, а при умножении на $\alpha$ умножаются на $\alpha$ [-@prop:lec25:coordinate-map]. Значит, если $x$ и $y$ имеют координаты $x_j$ и $y_j$, то
$$\varphi(\alpha x + \beta y) = \sum_{j=1}^n (\alpha x_j + \beta y_j) w_j = \alpha \sum_{j=1}^n x_j w_j + \beta \sum_{j=1}^n y_j w_j = \alpha \varphi(x) + \beta \varphi(y).$$
:::

Пример: оператор $\R^2 \to \R^2$ с $\varphi(e_1) = (1, 1)^T$ и $\varphi(e_2) = (2, 2)^T$ существует, хотя образы зависимы, и он единственный: $\varphi(x_1, x_2) = (x_1 + 2 x_2, \, x_1 + 2 x_2)^T$. Условие, что $e_1, \ldots, e_n$ — базис, существенно. Если векторы зависимы, образы нельзя задать произвольно: из $e_3 = e_1 + e_2$ следует $\varphi(e_3) = \varphi(e_1) + \varphi(e_2)$. Если векторы независимы, но не порождают $V_1$, линейное отображение с такими образами существует, но при $V_2 \ne \{0\}$ не одно: образы векторов, которыми набор дополняется до базиса, можно выбрать по-разному.

## Матрица линейного отображения {#sec:lec29:matrix}

Раз отображение определяется образами базиса, запишем эти образы координатами.

::: {.definition #def:lec29:map-matrix title="матрица линейного отображения"}
Пусть $\dim V_1 = n$, $\dim V_2 = m$, $\mathfrak e = (e_1, \ldots, e_n)$ — базис $V_1$, $\mathfrak f = (f_1, \ldots, f_m)$ — базис $V_2$, и $\varphi\colon V_1 \to V_2$ линейно. Разложим образы базисных векторов $V_1$ по базису $V_2$:
$$\varphi(e_j) = a_{1j} f_1 + a_{2j} f_2 + \ldots + a_{mj} f_m, \qquad j = 1, \ldots, n.$$
Матрица $A_{\mathfrak e \mathfrak f} = (a_{ij}) \in M_{m \times n}(F)$ называется *матрицей линейного отображения* $\varphi$ в паре базисов $\mathfrak e$, $\mathfrak f$; обозначается также $[\varphi]_{\mathfrak e \mathfrak f}$. Её $j$-й столбец — координаты $\varphi(e_j)$ в базисе $\mathfrak f$. В матричной записи
$$(\varphi(e_1), \ldots, \varphi(e_n)) = \mathfrak f \, A_{\mathfrak e \mathfrak f}.$$
:::

::: {.definition #def:lec29:operator-matrix title="матрица линейного оператора"}
Пусть $\varphi\colon V \to V$ — линейный оператор и $\mathfrak e = (e_1, \ldots, e_n)$ — базис $V$. *Матрица оператора* $\varphi$ в базисе $\mathfrak e$ — матрица $A_{\mathfrak e} = A_{\mathfrak e \mathfrak e} \in M_n(F)$: образы $\varphi(e_j)$ раскладываются по тому же базису $\mathfrak e$.
:::

Размер матрицы — $m \times n$: столбцов столько, сколько векторов в базисе $V_1$, строк — сколько координат у образа, то есть $\dim V_2$. Устройство то же, что у матрицы перехода [-@def:lec26:transition]: по столбцам стоят координаты векторов. Матрица перехода $T_{\mathfrak a \to \mathfrak b}$ — это матрица тождественного оператора $\Id_V$ в паре базисов $\mathfrak b$, $\mathfrak a$: $\Id(b_j) = b_j$, и $j$-й столбец — координаты $b_j$ в $\mathfrak a$.

::: {.example #ex:lec29:matrices title="матрицы операторов"}
- (а) В $V_3$ с базисом $\vec i, \vec j, \vec k$ возьмем проекцию на ось абсцисс: $\varphi(\vec x) = \operatorname{Pr}_L \vec x$, $L = \mathcal L(\vec i)$, параллельно плоскости $\mathcal L(\vec j, \vec k)$. Тогда $\varphi(\vec i) = \vec i = 1 \cdot \vec i + 0 \cdot \vec j + 0 \cdot \vec k$, $\varphi(\vec j) = \varphi(\vec k) = \vec 0$, и
$$A = \begin{pmatrix} 1 & 0 & 0 \\ 0 & 0 & 0 \\ 0 & 0 & 0 \end{pmatrix}.$$
- (б) Поворот плоскости $V_2$ на угол $\alpha$ в ортонормированном базисе $\vec i, \vec j$ (рис. [-@fig:lec29:rotation]): $\vec i \mapsto \cos\alpha \, \vec i + \sin\alpha \, \vec j$, $\vec j \mapsto -\sin\alpha \, \vec i + \cos\alpha \, \vec j$, поэтому
$$A = \begin{pmatrix} \cos\alpha & -\sin\alpha \\ \sin\alpha & \cos\alpha \end{pmatrix}.$$
- (в) Дифференцирование $D$ на $\R_2[x]$ в базисе $1, x, x^2$: $D(1) = 0$, $D(x) = 1$, $D(x^2) = 2x$, поэтому
$$A = \begin{pmatrix} 0 & 1 & 0 \\ 0 & 0 & 2 \\ 0 & 0 & 0 \end{pmatrix}.$$
- (г) Отображение $F^n \to F^m$, $X \mapsto BX$, в стандартных базисах имеет матрицу $B$: образ $e_j$ — это $j$-й столбец $B$.
:::

```{.tikz #fig:lec29:rotation caption="Поворот на угол $\\alpha$: образ $\\vec i$ имеет координаты $(\\cos\\alpha, \\sin\\alpha)$, образ $\\vec j$ — координаты $(-\\sin\\alpha, \\cos\\alpha)$. Это столбцы матрицы поворота"}
\begin{tikzpicture}[scale=2.2, >=Stealth]
  \draw[->] (-1.2,0) -- (1.4,0) node[right] {$x$};
  \draw[->] (0,-0.2) -- (0,1.35) node[above] {$y$};
  \draw[aux] (0,0) circle (1);
  \draw[->, thick] (0,0) -- (1,0) node[below right] {$\vec i$};
  \draw[->, thick] (0,0) -- (0,1) node[above left] {$\vec j$};
  \draw[->, thick, nbblue] (0,0) -- (0.866,0.5) node[above right] {$\varphi(\vec i)$};
  \draw[->, thick, nbblue] (0,0) -- (-0.5,0.866) node[above left] {$\varphi(\vec j)$};
  \draw[aux, nbblue] (0.866,0.5) -- (0.866,0) node[below] {$\cos\alpha$};
  \draw[aux, nbblue] (-0.5,0.866) -- (-0.5,0) node[below] {$-\sin\alpha$};
  \draw (0.3,0) arc (0:30:0.3); \node at (0.38,0.1) {$\alpha$};
  \draw (0,0.3) arc (90:120:0.3); \node at (-0.08,0.4) {$\alpha$};
\end{tikzpicture}
```

::: {.theorem #thm:lec29:coordinates title="действие отображения в координатах"}
Пусть $\varphi\colon V_1 \to V_2$ линейно, $A_{\mathfrak e \mathfrak f}$ — его матрица в паре базисов $\mathfrak e$, $\mathfrak f$, и $X^{\mathfrak e}$ — столбец координат вектора $x \in V_1$. Тогда столбец координат его образа равен
$$[\varphi(x)]^{\mathfrak f} = A_{\mathfrak e \mathfrak f} X^{\mathfrak e}.$$ {#eq:lec29:coordinates}
Для оператора: $[\varphi(x)]^{\mathfrak e} = A_{\mathfrak e} X^{\mathfrak e}$.
:::

::: proof
Пусть $x = x_1 e_1 + \ldots + x_n e_n$. По утверждению [-@prop:lec29:combinations] и определению матрицы
$$
\begin{aligned}
\varphi(x) &= x_1 \varphi(e_1) + \ldots + x_n \varphi(e_n) = x_1 \sum_{i=1}^m a_{i1} f_i + \ldots + x_n \sum_{i=1}^m a_{in} f_i \\
&= \sum_{i=1}^m (a_{i1} x_1 + \ldots + a_{in} x_n) f_i.
\end{aligned}
$$
Коэффициент при $f_i$ — $i$-я координата $\varphi(x)$, и он равен $i$-й строке $A_{\mathfrak e \mathfrak f}$, умноженной на столбец $X^{\mathfrak e}$.
:::

Проверим на дифференцировании: у $f = 3 - x + 4x^2$ столбец координат $(3, -1, 4)^T$, и
$$\begin{pmatrix} 0 & 1 & 0 \\ 0 & 0 & 2 \\ 0 & 0 & 0 \end{pmatrix} \begin{pmatrix} 3 \\ -1 \\ 4 \end{pmatrix} = \begin{pmatrix} -1 \\ 8 \\ 0 \end{pmatrix},$$
то есть $f' = -1 + 8x$.

::: {.corollary #cor:lec29:bijection title="отображения и матрицы"}
Пусть $\dim V_1 = n$, $\dim V_2 = m$ и базисы $\mathfrak e$, $\mathfrak f$ зафиксированы. Сопоставление $\varphi \mapsto A_{\mathfrak e \mathfrak f}$ — биекция между $\operatorname{Hom}(V_1, V_2)$ и $M_{m \times n}(F)$. Для операторов пространства $V$ размерности $n$ в фиксированном базисе — биекция с $M_n(F)$.
:::

::: proof
Разные отображения дают разные матрицы: по матрице образ каждого вектора восстанавливается формулой [-@eq:lec29:coordinates]. Любая матрица $A \in M_{m \times n}(F)$ получается: по теореме [-@thm:lec29:basis-images] есть линейное $\varphi$ с $\varphi(e_j) = a_{1j} f_1 + \ldots + a_{mj} f_m$, и его матрица — $A$.
:::

Из той же формулы следует, что матрица определяется равенством [-@eq:lec29:coordinates] однозначно: если $[\varphi(x)]^{\mathfrak f} = B X^{\mathfrak e}$ для всех $x$, то $B = A_{\mathfrak e \mathfrak f}$. Достаточно подставить $x = e_j$: слева $j$-й столбец $A_{\mathfrak e \mathfrak f}$, справа $j$-й столбец $B$. Этим доводом пользуемся ниже при замене базиса.

::: {.remark #rem:lec29:rows-trap tag="подводный камень"}
Координаты образов базисных векторов записываются в *столбцы*, а не в строки. Для оператора $\varphi(x_1, x_2) = (x_2, \, 2 x_1)$ на $\R^2$ имеем $\varphi(e_1) = (0, 2)^T$, $\varphi(e_2) = (1, 0)^T$, и $A = \begin{pmatrix} 0 & 1 \\ 2 & 0 \end{pmatrix}$. Если записать образы строками, получится $\begin{pmatrix} 0 & 2 \\ 1 & 0 \end{pmatrix}$, и формула [-@eq:lec29:coordinates] даст для $x = e_1$ столбец $(0, 1)^T$ вместо $(0, 2)^T$. Если оператор задан формулами координат, матрицу проще прочитать по строкам формул: в строке $i$ стоят коэффициенты $i$-й координаты образа. Здесь $y_1 = 0 \cdot x_1 + 1 \cdot x_2$, $y_2 = 2 x_1 + 0 \cdot x_2$.
:::

::: {.example #ex:lec29:virus title="эпидемия как линейный оператор"}
На острове распространяется вирус. Каждый день заболевают $15\,\%$ здоровых и выздоравливают $10\,\%$ больных; переболевший может заболеть снова. Если сегодня $x$ здоровых и $y$ больных, то завтра здоровых $0{,}85 x + 0{,}1 y$, а больных $0{,}15 x + 0{,}9 y$. Получился линейный оператор $\varphi\colon \R^2 \to \R^2$ с матрицей в стандартном базисе
$$A = \begin{pmatrix} 0{,}85 & 0{,}1 \\ 0{,}15 & 0{,}9 \end{pmatrix}.$$
Если сначала все $1000$ жителей здоровы, то через день $A (1000, 0)^T = (850, 150)^T$, а еще через день
$$A \begin{pmatrix} 850 \\ 150 \end{pmatrix} = \begin{pmatrix} 722{,}5 + 15 \\ 127{,}5 + 135 \end{pmatrix} = \begin{pmatrix} 737{,}5 \\ 262{,}5 \end{pmatrix}.$$
Сумма координат каждый день та же: у каждого столбца $A$ сумма элементов равна $1$, никто не появляется и не исчезает. Есть и состояние, которое не меняется: $A (400, 600)^T = (340 + 60, \, 60 + 540)^T = (400, 600)^T$. Что будет через месяц, удобно считать в другом базисе (пример [-@ex:lec29:virus-basis]).
:::

### Оператор по образам произвольного базиса {#sec:lec29:by-images}

Прием для задач вида «оператор переводит векторы $a_1, \ldots, a_n$ в $b_1, \ldots, b_n$; найди его матрицу в стандартном базисе». По теореме [-@thm:lec29:basis-images] такой оператор существует и единствен, если $a_1, \ldots, a_n$ — базис. Пусть $C$ — матрица, столбцы которой — координаты $a_j$ в базисе $\mathfrak e$, $B$ — то же для $b_j$, и $A$ — искомая матрица в базисе $\mathfrak e$. По формуле [-@eq:lec29:coordinates] столбец координат $\varphi(a_j)$ равен $A$, умноженной на $j$-й столбец $C$. Значит, условие $\varphi(a_j) = b_j$ при всех $j$ записывается одним матричным равенством
$$A C = B, \qquad A = B C^{-1}.$$
Матрица $C$ невырожденная ровно тогда, когда $a_1, \ldots, a_n$ — базис [-@prop:lec26:nondegenerate]. Уравнение $AC = B$ — матричное уравнение вида $XC = B$, и его решают как в утверждении [-@prop:lec06:matrix-equations]: либо вычисляют $C^{-1}$, либо приводят $(C^T \mid B^T)$ преобразованиями строк к $(E \mid A^T)$.

Пример на $\R^2$: $\varphi(a_1) = b_1$, $\varphi(a_2) = b_2$ при $a_1 = (1, 1)^T$, $a_2 = (1, 2)^T$, $b_1 = (3, 0)^T$, $b_2 = (5, 1)^T$. Тогда
$$C = \begin{pmatrix} 1 & 1 \\ 1 & 2 \end{pmatrix}, \quad C^{-1} = \begin{pmatrix} 2 & -1 \\ -1 & 1 \end{pmatrix}, \quad A = \begin{pmatrix} 3 & 5 \\ 0 & 1 \end{pmatrix} \begin{pmatrix} 2 & -1 \\ -1 & 1 \end{pmatrix} = \begin{pmatrix} 1 & 2 \\ -1 & 1 \end{pmatrix}.$$
Проверка: $A (1, 1)^T = (3, 0)^T$ и $A (1, 2)^T = (5, 1)^T$.

::: {.remark #rem:lec29:bc-order tag="подводный камень"}
Порядок множителей не переставляется: $A = B C^{-1}$, а не $C^{-1} B$. В примере выше
$$C^{-1} B = \begin{pmatrix} 2 & -1 \\ -1 & 1 \end{pmatrix} \begin{pmatrix} 3 & 5 \\ 0 & 1 \end{pmatrix} = \begin{pmatrix} 6 & 9 \\ -3 & -4 \end{pmatrix},$$
и эта матрица переводит $(1, 1)^T$ в $(15, -7)^T$, а не в $b_1$. Матрица $C^{-1} B$ тоже имеет смысл: это матрица $\varphi$ в базисе $a_1, \ldots, a_n$, её столбцы — координаты $b_j$ в базисе из $a$. Это частный случай формулы замены базиса из следующего раздела.
:::

## Матрица при замене базиса {#sec:lec29:change}

Матрица оператора зависит от базиса, и удачный базис упрощает её. Проекция $\varphi$ плоскости $\R^2$ на прямую $H_1 = \mathcal L(f_1)$, $f_1 = (1, 1)^T$, параллельно прямой $H_2 = \mathcal L(f_2)$, $f_2 = (1, -1)^T$ (рис. [-@fig:lec29:projection]), переводит $f_1$ в себя, а $f_2$ в ноль. В базисе $\mathfrak f = (f_1, f_2)$ её матрица $\begin{pmatrix} 1 & 0 \\ 0 & 0 \end{pmatrix}$. Какой она будет в стандартном базисе?

::: {.theorem #thm:lec29:operator-change title="матрица оператора в новом базисе"}
Пусть $V$ конечномерно, $\varphi\colon V \to V$ — линейный оператор, $A = A_{\mathfrak e}$ и $A' = A_{\mathfrak e'}$ — его матрицы в базисах $\mathfrak e$ и $\mathfrak e'$, и $T = T_{\mathfrak e \to \mathfrak e'}$. Тогда
$$A' = T^{-1} A T.$$ {#eq:lec29:operator-change}
:::

::: proof
Возьмем $x \in V$ и обозначим $Y = [\varphi(x)]^{\mathfrak e}$, $Y' = [\varphi(x)]^{\mathfrak e'}$. По теореме [-@thm:lec29:coordinates] $Y = A X$ и $Y' = A' X'$, где $X$, $X'$ — координаты $x$. По формуле замены координат [-@prop:lec26:coordinates] $X = T X'$ и $Y = T Y'$. Подставим в первое равенство: $T Y' = A T X'$. Матрица $T$ невырожденная; умножим слева на $T^{-1}$: $Y' = T^{-1} A T X'$. Это верно для любого $x$, а матрица, которая при всех $x$ переводит $X'$ в $Y'$, единственна (абзац после следствия [-@cor:lec29:bijection]). Значит, $A' = T^{-1} A T$.
:::

Вернемся к проекции. Здесь известна матрица $A' = \begin{pmatrix} 1 & 0 \\ 0 & 0 \end{pmatrix}$ в базисе $\mathfrak f$, а нужна $A$ в стандартном базисе $\mathfrak e$. Из [-@eq:lec29:operator-change] $A = T A' T^{-1}$, где
$$T = T_{\mathfrak e \to \mathfrak f} = \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix}, \qquad T^{-1} = \frac12 \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix},$$
$$A = \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix} \begin{pmatrix} 1 & 0 \\ 0 & 0 \end{pmatrix} \cdot \frac12 \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix} = \begin{pmatrix} 1 & 0 \\ 1 & 0 \end{pmatrix} \cdot \frac12 \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix} = \frac12 \begin{pmatrix} 1 & 1 \\ 1 & 1 \end{pmatrix}.$$
Значит, $\varphi(x_1, x_2) = \left(\frac{x_1 + x_2}{2}, \frac{x_1 + x_2}{2}\right)^T$. Проверка: $A f_1 = (1, 1)^T = f_1$, $A f_2 = (0, 0)^T$.

```{.tikz #fig:lec29:projection caption="Проекция на прямую $x_2 = x_1$ параллельно прямой $x_2 = -x_1$: вектор $x = (2, 0)^T$ переходит в $\\varphi(x) = (1, 1)^T$. Прямая $H_2$ — ядро оператора, прямая $H_1$ — его образ"}
\begin{tikzpicture}[scale=1.2, >=Stealth]
  \draw[->] (-1.8,0) -- (2.6,0) node[right] {$x_1$};
  \draw[->] (0,-1.8) -- (0,2.2) node[above] {$x_2$};
  \draw[thick, nbblue] (-1.6,-1.6) -- (2,2) node[above right] {$H_1 = \operatorname{Im} \varphi$};
  \draw[thick, nbred] (-1.5,1.5) -- (1.8,-1.8) node[below right] {$H_2 = \operatorname{Ker} \varphi$};
  \draw[->, thick] (0,0) -- (2,0) node[below] {$x$};
  \draw[->, thick, nbblue] (0,0) -- (1,1) node[left=2pt] {$\varphi(x)$};
  \draw[aux] (2,0) -- (1,1);
  \fill (2,0) circle (0.04);
  \fill[nbblue] (1,1) circle (0.04);
\end{tikzpicture}
```

::: {.example #ex:lec29:virus-basis title="эпидемия в удобном базисе"}
Вернемся к оператору из примера [-@ex:lec29:virus]. Вектор $f_1 = (2, 3)^T$ оператор не меняет: $A f_1 = (1{,}7 + 0{,}3, \, 0{,}3 + 2{,}7)^T = f_1$. Вектор $f_2 = (1, -1)^T$ он умножает на $0{,}75$: $A f_2 = (0{,}85 - 0{,}1, \, 0{,}15 - 0{,}9)^T = (0{,}75, -0{,}75)^T$. Найдем матрицу в базисе $\mathfrak f = (f_1, f_2)$ по формуле [-@eq:lec29:operator-change]:
$$T = \begin{pmatrix} 2 & 1 \\ 3 & -1 \end{pmatrix}, \quad T^{-1} = \frac15 \begin{pmatrix} 1 & 1 \\ 3 & -2 \end{pmatrix}, \quad A T = \begin{pmatrix} 2 & 0{,}75 \\ 3 & -0{,}75 \end{pmatrix}, \quad T^{-1} A T = \begin{pmatrix} 1 & 0 \\ 0 & 0{,}75 \end{pmatrix}.$$
В этом базисе оператор растягивает каждую координату отдельно: на $1$ по $f_1$ и на $0{,}75$ по $f_2$. После $k$ дней вторая координата умножится на $0{,}75^k$ и станет близка к нулю, поэтому любое начальное состояние приближается к кратному $f_1$, то есть к доле $2 : 3$ здоровых и больных. Как находить такие векторы и как с их помощью возводить матрицу в степень — в следующей лекции.
:::

Тот же вывод работает для отображения между двумя пространствами, только замена координат делается в каждом из них своя.

::: {.theorem #thm:lec29:map-change title="матрица отображения в новых базисах"}
Пусть $V_1$, $V_2$ конечномерны, $\varphi\colon V_1 \to V_2$ линейно, $\mathfrak e$, $\mathfrak e'$ — базисы $V_1$, $\mathfrak f$, $\mathfrak f'$ — базисы $V_2$, $T_1 = T_{\mathfrak e \to \mathfrak e'}$, $T_2 = T_{\mathfrak f \to \mathfrak f'}$. Тогда
$$A_{\mathfrak e' \mathfrak f'} = T_2^{-1} A_{\mathfrak e \mathfrak f} T_1.$$ {#eq:lec29:map-change}
:::

::: proof
Для $x \in V_1$ и $y = \varphi(x)$ по теореме [-@thm:lec29:coordinates] $Y^{\mathfrak f} = A_{\mathfrak e \mathfrak f} X^{\mathfrak e}$ и $Y^{\mathfrak f'} = A_{\mathfrak e' \mathfrak f'} X^{\mathfrak e'}$. Замена координат в $V_1$ дает $X^{\mathfrak e} = T_1 X^{\mathfrak e'}$, в $V_2$ — $Y^{\mathfrak f} = T_2 Y^{\mathfrak f'}$. Подставим: $T_2 Y^{\mathfrak f'} = A_{\mathfrak e \mathfrak f} T_1 X^{\mathfrak e'}$, откуда $Y^{\mathfrak f'} = T_2^{-1} A_{\mathfrak e \mathfrak f} T_1 X^{\mathfrak e'}$ при всех $x$, и матрица совпадает с $A_{\mathfrak e' \mathfrak f'}$ по единственности.
:::

Размеры согласованы: $T_2^{-1}$ размера $m \times m$, $A_{\mathfrak e \mathfrak f}$ размера $m \times n$, $T_1$ размера $n \times n$. При $V_1 = V_2$, $\mathfrak f = \mathfrak e$, $\mathfrak f' = \mathfrak e'$ получается теорема [-@thm:lec29:operator-change]. Пример: отображение $\varphi\colon \R^2 \to \R$, $\varphi(x) = x_1 + x_2$, в стандартных базисах имеет матрицу $(1 \ \ 1)$. Если в $\R^2$ взять базис $(1, 0)^T$, $(1, -1)^T$, а в $\R$ — базис из вектора $2$, то $T_1 = \begin{pmatrix} 1 & 1 \\ 0 & -1 \end{pmatrix}$, $T_2 = (2)$, и
$$A_{\mathfrak e' \mathfrak f'} = \frac12 \, (1 \ \ 1) \begin{pmatrix} 1 & 1 \\ 0 & -1 \end{pmatrix} = \left(\tfrac12 \ \ 0\right).$$
Прямо: $\varphi(1, 0) = 1 = \frac12 \cdot 2$, $\varphi(1, -1) = 0$.

::: {.remark #rem:lec29:forms-vs-operators tag="подводный камень"}
У квадратичной формы матрица меняется по правилу $T^T A T$ [-@thm:lec27:quadratic-change], у оператора — по правилу $T^{-1} A T$. Путать их нельзя: это разные объекты, хотя оба записываются квадратной матрицей. Форма сопоставляет вектору число, и координаты подставляются в нее дважды. Оператор сопоставляет вектору вектор, и пересчитывать надо и координаты аргумента, и координаты образа. На примере: для $A = \begin{pmatrix} 1 & 0 \\ 0 & 0 \end{pmatrix}$ и $T = \begin{pmatrix} 1 & 1 \\ 0 & 1 \end{pmatrix}$
$$T^T A T = \begin{pmatrix} 1 & 1 \\ 1 & 1 \end{pmatrix}, \qquad T^{-1} A T = \begin{pmatrix} 1 & 1 \\ 0 & 0 \end{pmatrix}.$$
Первая матрица — форма $x_1^2$ в новых координатах, $(y_1 + y_2)^2$. Вторая — проекция на ось $x_1$ параллельно оси $x_2$ в базисе $(1, 0)^T$, $(1, 1)^T$: второй базисный вектор переходит в $(1, 0)^T$, то есть в первый. Определитель, ранг и след у $T^{-1} A T$ и $A$ совпадают; у $T^T A T$ и $A$ — только ранг и знак определителя.
:::

## Ядро и образ {#sec:lec29:kernel-image}

У проекции из рис. [-@fig:lec29:projection] есть два выделенных подпространства: прямая $H_2$, которая целиком переходит в ноль, и прямая $H_1$, куда попадают все значения. У гомоморфизма групп такие множества назывались ядром и образом [-@def:lec19:kernel].

::: {.definition #def:lec29:kernel-image title="ядро и образ"}
*Ядром* линейного отображения $\varphi\colon V_1 \to V_2$ называется множество
$$\operatorname{Ker} \varphi = \{x \in V_1 \mid \varphi(x) = 0\} = \varphi^{-1}(0) \subseteq V_1,$$
*образом* — множество
$$\operatorname{Im} \varphi = \{y \in V_2 \mid \exists x \in V_1\colon \varphi(x) = y\} = \varphi(V_1) \subseteq V_2.$$
:::

Это те же ядро и образ, что у гомоморфизма $(V_1, +) \to (V_2, +)$. Ядро и образ любого гомоморфизма групп — подгруппы ([-@prop:lec19:kernel-subgroup], [-@prop:lec19:image-subgroup]), но для подпространства нужна еще замкнутость относительно умножения на скаляр.

::: {.proposition #prop:lec29:subspaces title="ядро и образ — подпространства"}
$\operatorname{Ker} \varphi$ — подпространство $V_1$, $\operatorname{Im} \varphi$ — подпространство $V_2$. Если $e_1, \ldots, e_n$ — базис $V_1$, то $\operatorname{Im} \varphi = \mathcal L(\varphi(e_1), \ldots, \varphi(e_n))$.
:::

::: proof
Оба множества непусты: $\varphi(0) = 0$, поэтому $0 \in \operatorname{Ker} \varphi$ и $0 \in \operatorname{Im} \varphi$. Если $\varphi(x) = \varphi(y) = 0$, то $\varphi(\alpha x + \beta y) = \alpha \cdot 0 + \beta \cdot 0 = 0$. Если $u = \varphi(x)$ и $v = \varphi(y)$, то $\alpha u + \beta v = \varphi(\alpha x + \beta y) \in \operatorname{Im} \varphi$. По критерию подпространства [-@prop:lec26:subspace-criterion] оба множества — подпространства.

Каждый $x \in V_1$ — комбинация $x_1 e_1 + \ldots + x_n e_n$, поэтому $\varphi(x) = x_1 \varphi(e_1) + \ldots + x_n \varphi(e_n) \in \mathcal L(\varphi(e_1), \ldots, \varphi(e_n))$. Обратно, всякая комбинация $\sum \lambda_j \varphi(e_j)$ равна $\varphi\left(\sum \lambda_j e_j\right)$ и лежит в образе.
:::

Критерий инъективности переносится с гомоморфизмов групп без изменений [-@thm:lec19:injectivity]: линейное отображение инъективно тогда и только тогда, когда $\operatorname{Ker} \varphi = \{0\}$. Если $\varphi(x) = \varphi(y)$, то $\varphi(x - y) = 0$, и при нулевом ядре $x = y$.

### Как найти ядро и образ по матрице {#sec:lec29:compute}

Пусть $V_1$, $V_2$ конечномерны, $A = A_{\mathfrak e \mathfrak f}$ и $r = \operatorname{Rg} A$. Формула [-@eq:lec29:coordinates] переводит оба вопроса на язык матриц.

- *Ядро.* $\varphi(x) = 0$ тогда и только тогда, когда $A X^{\mathfrak e} = 0$. Ядро в координатах — пространство решений однородной системы с матрицей $A$, его базис — ФСР, и $\dim \operatorname{Ker} \varphi = n - r$ [-@prop:lec25:solution-space].
- *Образ.* По утверждению [-@prop:lec29:subspaces] образ порожден векторами $\varphi(e_j)$, а их координаты — столбцы $A$. Поэтому $\dim \operatorname{Im} \varphi = \operatorname{Rg} A$, а базис образа составляют векторы, координаты которых — базисные столбцы $A$ [-@prop:lec26:rank-matrix].

В частности, $\operatorname{Rg} A_{\mathfrak e \mathfrak f} = \dim \operatorname{Im} \varphi$ для любых базисов: ранг матрицы отображения от выбора базисов не зависит. Это число называют *рангом* отображения $\varphi$.

::: {.example #ex:lec29:kernel-image title="ядро и образ по матрице"}
Пусть $\varphi\colon \R^3 \to \R^3$ имеет в стандартном базисе матрицу
$$A = \begin{pmatrix} 1 & 2 & 3 \\ 2 & 4 & 6 \\ 1 & 1 & 1 \end{pmatrix}.$$
Вычтем из второй строки удвоенную первую, из третьей — первую, и поменяем строки местами:
$$A \to \begin{pmatrix} 1 & 2 & 3 \\ 0 & -1 & -2 \\ 0 & 0 & 0 \end{pmatrix}, \qquad r = 2.$$
*Ядро:* $x_2 = -2 x_3$, $x_1 = -2 x_2 - 3 x_3 = x_3$. При $x_3 = 1$ получаем $\operatorname{Ker} \varphi = \mathcal L((1, -2, 1)^T)$; проверка по третьей строке $A$: $1 - 2 + 1 = 0$.
*Образ:* ведущие элементы ступенчатого вида стоят в столбцах $1$ и $2$, они базисные [-@prop:lec08:leading-columns]. Значит, $\operatorname{Im} \varphi = \mathcal L((1, 2, 1)^T, (2, 4, 1)^T)$.
Размерности: $1 + 2 = 3$.
:::

::: {.remark #rem:lec29:kernel-image-corner tag="корнер-кейс"}
- *Нулевое отображение:* $\operatorname{Ker} = V_1$, $\operatorname{Im} = \{0\}$, матрица нулевая в любых базисах.
- *Тождественный оператор* и вообще оператор с невырожденной матрицей: $\operatorname{Ker} = \{0\}$, $\operatorname{Im} = V$.
- *$V_1 = \{0\}$:* единственное отображение нулевое, $\operatorname{Ker} = \operatorname{Im} = \{0\}$. Базис $V_1$ пустой, и матрица имеет размер $m \times 0$: в формулах ниже $n = 0$.
- *Ядро и образ — подпространства разных пространств* при $V_1 \ne V_2$: ядро состоит из векторов $V_1$, образ — из векторов $V_2$. Даже для оператора их нельзя путать: столбец $(1, -2, 1)^T$ из примера [-@ex:lec29:kernel-image] лежит в ядре, но не в образе.
:::

### Размерности ядра и образа {#sec:lec29:rank-nullity}

В примере [-@ex:lec29:kernel-image] размерности ядра и образа в сумме дали размерность $V_1$. Это верно всегда.

::: {.theorem #thm:lec29:rank-nullity title="о размерностях ядра и образа"}
Пусть $V_1$ конечномерно и $\varphi\colon V_1 \to V_2$ линейно. Тогда
$$\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V_1.$$ {#eq:lec29:rank-nullity}
:::

::: proof
*Идея:* базис ядра дополняем до базиса $V_1$; образы добавленных векторов и есть базис образа.

Пусть $n = \dim V_1$, $e_1, \ldots, e_k$ — базис $\operatorname{Ker} \varphi$ (при $\operatorname{Ker} \varphi = \{0\}$ он пустой, $k = 0$). Это независимый набор в $V_1$, и по лемме [-@lem:lec26:extend-basis] его можно дополнить до базиса $e_1, \ldots, e_n$ пространства $V_1$. Докажем, что $\varphi(e_{k+1}), \ldots, \varphi(e_n)$ — базис $\operatorname{Im} \varphi$; тогда $\dim \operatorname{Im} \varphi = n - k$.

*Порождают.* По утверждению [-@prop:lec29:subspaces] образ порожден векторами $\varphi(e_1), \ldots, \varphi(e_n)$, а первые $k$ из них равны нулю.

*Независимы.* Пусть $\lambda_{k+1} \varphi(e_{k+1}) + \ldots + \lambda_n \varphi(e_n) = 0$. Тогда $\varphi(\lambda_{k+1} e_{k+1} + \ldots + \lambda_n e_n) = 0$, то есть вектор $z = \lambda_{k+1} e_{k+1} + \ldots + \lambda_n e_n$ лежит в ядре и раскладывается по его базису: $z = \mu_1 e_1 + \ldots + \mu_k e_k$. Получаем
$$\mu_1 e_1 + \ldots + \mu_k e_k - \lambda_{k+1} e_{k+1} - \ldots - \lambda_n e_n = 0,$$
и из независимости базиса $e_1, \ldots, e_n$ все коэффициенты нулевые, в том числе $\lambda_{k+1} = \ldots = \lambda_n = 0$.
:::

Когда $V_2$ тоже конечномерно, то же равенство получается из раздела «Как найти ядро и образ по матрице»: $\dim \operatorname{Ker} \varphi = n - r$ и $\dim \operatorname{Im} \varphi = r$. Доказательство через базис ядра не требует конечномерности $V_2$ и дает больше: базис, в котором отображение особенно просто устроено.

::: {.corollary #cor:lec29:normal-form title="простейший вид матрицы отображения"}
Пусть $V_1$, $V_2$ конечномерны и $r = \dim \operatorname{Im} \varphi$. Тогда есть базисы $V_1$ и $V_2$, в которых матрица $\varphi$ имеет вид $\begin{pmatrix} E_r & 0 \\ 0 & 0 \end{pmatrix}$ (единичный блок $r \times r$ в левом верхнем углу, остальные элементы нули).
:::

::: proof
Возьмем базис $e_1, \ldots, e_n$ из доказательства теоремы и переставим его: сначала $e_{k+1}, \ldots, e_n$, потом базис ядра $e_1, \ldots, e_k$. Векторы $f_1 = \varphi(e_{k+1}), \ldots, f_r = \varphi(e_n)$, $r = n - k$, независимы; дополним их до базиса $f_1, \ldots, f_m$ пространства $V_2$. В этих базисах первые $r$ векторов переходят в $f_1, \ldots, f_r$, а остальные — в ноль, и столбцы матрицы такие, как сказано.
:::

Например, у отображения $\varphi\colon \R^3 \to \R^2$ с матрицей $\begin{pmatrix} 1 & 0 & 1 \\ 0 & 1 & 1 \end{pmatrix}$ в стандартных базисах ядро — $\mathcal L((1, 1, -1)^T)$, а $\varphi(e_1) = e_1$, $\varphi(e_2) = e_2$. В базисе $e_1, e_2, (1, 1, -1)^T$ пространства $\R^3$ и стандартном базисе $\R^2$ матрица равна $\begin{pmatrix} 1 & 0 & 0 \\ 0 & 1 & 0 \end{pmatrix}$.

Для оператора одного базиса, как в следствии, обычно нет: базис в $V$ один, и для образов уже не остается свободы. Каким может быть простейший вид матрицы оператора, выясним, когда появятся собственные векторы.

Формула [-@eq:lec29:rank-nullity] — аналог равенства $|G_1| = |\operatorname{Ker} f| \cdot |\operatorname{Im} f|$ для конечных групп [-@cor:lec20:orders]: размерность играет роль порядка, а произведение превращается в сумму. Над конечным полем $\F_q$ одно получается из другого: пространство размерности $d$ содержит $q^d$ векторов.

::: {.example #ex:lec29:derivative-kernel title="дифференцирование"}
Для $D\colon \R_n[x] \to \R_n[x]$, $Df = f'$, ядро — константы: $f' = 0$ только у постоянных многочленов, $\operatorname{Ker} D = \mathcal L(1)$. Образ — $\R_{n-1}[x]$: производная многочлена степени не выше $n$ имеет степень не выше $n - 1$, и любой $g \in \R_{n-1}[x]$ — производная своей первообразной из $\R_n[x]$. Проверка формулы: $1 + n = n + 1 = \dim \R_n[x]$.

При $n \ge 1$ константа $1$ лежит и в ядре, и в образе, поэтому $\operatorname{Ker} D \cap \operatorname{Im} D \ne \{0\}$ и сумма $\operatorname{Ker} D + \operatorname{Im} D$ не прямая.
:::

::: {.remark #rem:lec29:not-direct tag="частое заблуждение"}
«*Раз $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V$, то $V = \operatorname{Ker} \varphi \oplus \operatorname{Im} \varphi$*». Нет: формула говорит только о размерностях, а прямая сумма требует еще $\operatorname{Ker} \varphi \cap \operatorname{Im} \varphi = \{0\}$ [-@cor:lec27:direct-dim]. Для дифференцирования это нарушено (пример [-@ex:lec29:derivative-kernel]); еще проще — оператор на $\R^2$ с матрицей $\begin{pmatrix} 0 & 1 \\ 0 & 0 \end{pmatrix}$: $\varphi(e_1) = 0$, $\varphi(e_2) = e_1$, и $\operatorname{Ker} \varphi = \operatorname{Im} \varphi = \mathcal L(e_1)$. Для проекции (рис. [-@fig:lec29:projection]) разложение $V = \operatorname{Ker} \varphi \oplus \operatorname{Im} \varphi$ верно, но это свойство проекции, а не всех операторов.
:::

Для оператора конечномерного пространства формула дает неожиданное следствие: инъективность и сюръективность равносильны.

::: {.corollary #cor:lec29:injective-surjective title="инъективность и сюръективность оператора"}
Пусть $\dim V = n < \infty$, $\varphi\colon V \to V$ — линейный оператор и $A$ — его матрица в каком-нибудь базисе. Следующие условия равносильны:

1. $\varphi$ инъективен, то есть $\operatorname{Ker} \varphi = \{0\}$;
2. $\varphi$ сюръективен, то есть $\operatorname{Im} \varphi = V$;
3. $\det A \ne 0$.
:::

::: proof
По формуле [-@eq:lec29:rank-nullity] $\operatorname{Ker} \varphi = \{0\}$ тогда и только тогда, когда $\dim \operatorname{Im} \varphi = n$, а подпространство размерности $n$ в $n$-мерном $V$ — это само $V$ [-@prop:lec26:subspace-dim]. Это равносильность 1 и 2. Далее, $\dim \operatorname{Im} \varphi = \operatorname{Rg} A$, а для квадратной матрицы $\operatorname{Rg} A = n$ равносильно $\det A \ne 0$ [-@thm:lec08:nondegenerate].
:::

Без конечномерности следствие неверно. На пространстве $\R[x]$ всех многочленов дифференцирование сюръективно (у каждого многочлена есть первообразная-многочлен), но не инъективно: $D(1) = D(2) = 0$. А умножение на $x$, $f \mapsto x f$, инъективно, но не сюръективно: константа $1$ не делится на $x$.

# Практика

::: {.problem #prob:lec29:is-linear title="линейно или нет"}
Какие из отображений линейны?

- (а) $\varphi\colon \R^3 \to \R^2$, $\varphi(x) = (x_1 - x_3, \, 2 x_2 + x_3)^T$.
- (б) $\varphi\colon \R^2 \to \R^2$, $\varphi(x) = (x_1 + x_2, \, x_2 - 3)^T$.
- (в) $\varphi\colon \R^2 \to \R^2$, $\varphi(x) = (x_1 x_2, \, x_1)^T$.
- (г) $\varphi\colon \R_2[x] \to \R_2[x]$, $\varphi(f)(x) = f(x + 1)$.
:::

::: solution
*Ключ:* сначала проверяем $\varphi(0) = 0$ — это отсекает отображения со свободным членом; для остальных — либо доказываем оба условия, либо предъявляем конкретные векторы, на которых условие нарушено.

(а) Каждая координата образа — линейная комбинация координат $x$ без свободного члена, поэтому $\varphi(x) = AX$ с $A = \begin{pmatrix} 1 & 0 & -1 \\ 0 & 2 & 1 \end{pmatrix}$, а умножение на матрицу линейно.

(б) $\varphi(0) = (0, -3)^T \ne 0$, отображение не линейно.

(в) $\varphi(0) = 0$, но $\varphi(2 \cdot (1, 1)) = \varphi(2, 2) = (4, 2)^T$, а $2 \varphi(1, 1) = (2, 2)^T$. Условие 2 нарушено.

(г) Если $f$ — многочлен степени не выше $2$, то $f(x + 1)$ — тоже, поэтому $\varphi$ действует из $\R_2[x]$ в $\R_2[x]$. Далее, $\varphi(\alpha f + \beta g)(x) = \alpha f(x + 1) + \beta g(x + 1)$: значение суммы функций в точке $x + 1$ — сумма значений. Оператор линеен.

*Ответ:*

- (а) линейно;
- (б) не линейно;
- (в) не линейно;
- (г) линейно.
:::

::: {.problem #prob:lec29:matrix-values title="матрица в паре базисов и образ вектора"}
Отображение $\varphi\colon \R_2[x] \to \R^2$ задано формулой $\varphi(f) = (f(0), f(1))^T$. Найди его матрицу в паре базисов $1, x, x^2$ и $e_1, e_2$, а затем с её помощью $\varphi(2 - x + 3x^2)$.
:::

::: solution
*Ключ:* столбцы матрицы — координаты образов базисных векторов $\R_2[x]$ в базисе $\R^2$.

$\varphi(1) = (1, 1)^T$, $\varphi(x) = (0, 1)^T$, $\varphi(x^2) = (0, 1)^T$. Матрица размера $2 \times 3$:
$$A = \begin{pmatrix} 1 & 0 & 0 \\ 1 & 1 & 1 \end{pmatrix}.$$
Координаты $f = 2 - x + 3x^2$ в базисе $1, x, x^2$ — $(2, -1, 3)^T$, и
$$A \begin{pmatrix} 2 \\ -1 \\ 3 \end{pmatrix} = \begin{pmatrix} 2 \\ 2 - 1 + 3 \end{pmatrix} = \begin{pmatrix} 2 \\ 4 \end{pmatrix}.$$
Проверка: $f(0) = 2$, $f(1) = 2 - 1 + 3 = 4$.

*Ответ:* $A = \begin{pmatrix} 1 & 0 & 0 \\ 1 & 1 & 1 \end{pmatrix}$, $\varphi(2 - x + 3x^2) = (2, 4)^T$.
:::

::: {.problem #prob:lec29:matrix-space title="оператор на пространстве матриц"}
Найди матрицу оператора $\varphi(X) = X M$ на $M_2(\R)$, где $M = \begin{pmatrix} 1 & 2 \\ 0 & 3 \end{pmatrix}$, в базисе $E_{11}, E_{12}, E_{21}, E_{22}$.
:::

::: solution
*Ключ:* матрица оператора на $M_2(\R)$ имеет размер $4 \times 4$, потому что $\dim M_2(\R) = 4$; столбец — четыре координаты образа $E_{ij}$ в базисе из матричных единиц.

Линейность: $(\alpha X + \beta Y) M = \alpha X M + \beta Y M$. У $E_{11} M$ первая строка равна первой строке $M$, вторая нулевая; у $E_{12} M$ первая строка равна второй строке $M$:
$$E_{11} M = \begin{pmatrix} 1 & 2 \\ 0 & 0 \end{pmatrix} = E_{11} + 2 E_{12}, \qquad E_{12} M = \begin{pmatrix} 0 & 3 \\ 0 & 0 \end{pmatrix} = 3 E_{12}.$$
Так же $E_{21} M = E_{21} + 2 E_{22}$ и $E_{22} M = 3 E_{22}$. Записываем координаты образов в столбцы:
$$A = \begin{pmatrix} 1 & 0 & 0 & 0 \\ 2 & 3 & 0 & 0 \\ 0 & 0 & 1 & 0 \\ 0 & 0 & 2 & 3 \end{pmatrix}.$$
Матрица оператора — не $M$ и даже не матрица $2 \times 2$: в ней по диагонали стоят два блока $M^T$.

*Ответ:* $A = \begin{pmatrix} 1 & 0 & 0 & 0 \\ 2 & 3 & 0 & 0 \\ 0 & 0 & 1 & 0 \\ 0 & 0 & 2 & 3 \end{pmatrix}$.
:::

::: {.problem #prob:lec29:by-images title="оператор по образам базиса"}
Докажи, что существует единственный линейный оператор на $\R^3$, переводящий векторы
$$a_1 = (1, 0, 0)^T, \quad a_2 = (1, 1, 0)^T, \quad a_3 = (1, 1, 1)^T$$
соответственно в
$$b_1 = (1, 2, 0)^T, \quad b_2 = (0, 1, 1)^T, \quad b_3 = (2, 0, 1)^T,$$
и найди его матрицу в стандартном базисе.
:::

::: solution
*Ключ:* условие $\varphi(a_j) = b_j$ — это $A C = B$, где столбцы $C$ и $B$ — векторы $a_j$ и $b_j$; отсюда $A = B C^{-1}$.

$$C = \begin{pmatrix} 1 & 1 & 1 \\ 0 & 1 & 1 \\ 0 & 0 & 1 \end{pmatrix}, \qquad \det C = 1 \ne 0,$$
поэтому $a_1, a_2, a_3$ — базис, и по теореме [-@thm:lec29:basis-images] оператор существует и единствен. Обратная матрица (столбцы находятся из $e_1 = a_1$, $e_2 = a_2 - a_1$, $e_3 = a_3 - a_2$):
$$C^{-1} = \begin{pmatrix} 1 & -1 & 0 \\ 0 & 1 & -1 \\ 0 & 0 & 1 \end{pmatrix}.$$
Тогда
$$A = B C^{-1} = \begin{pmatrix} 1 & 0 & 2 \\ 2 & 1 & 0 \\ 0 & 1 & 1 \end{pmatrix} \begin{pmatrix} 1 & -1 & 0 \\ 0 & 1 & -1 \\ 0 & 0 & 1 \end{pmatrix} = \begin{pmatrix} 1 & -1 & 2 \\ 2 & -1 & -1 \\ 0 & 1 & 0 \end{pmatrix}.$$
Проверка: $A a_2 = (1 - 1, \, 2 - 1, \, 0 + 1)^T = (0, 1, 1)^T = b_2$, $A a_3 = (1 - 1 + 2, \, 2 - 1 - 1, \, 1)^T = (2, 0, 1)^T = b_3$.

*Ответ:* $A = \begin{pmatrix} 1 & -1 & 2 \\ 2 & -1 & -1 \\ 0 & 1 & 0 \end{pmatrix}$.
:::

::: {.problem #prob:lec29:operator-change title="матрица оператора в новом базисе"}
Оператор на $\R^2$ имеет в стандартном базисе матрицу $A = \begin{pmatrix} 4 & -2 \\ 1 & 1 \end{pmatrix}$. Найди его матрицу в базисе $f_1 = (1, 1)^T$, $f_2 = (2, 1)^T$.
:::

::: solution
*Ключ:* $A' = T^{-1} A T$, где столбцы $T$ — координаты новых базисных векторов в старом базисе.

$$T = \begin{pmatrix} 1 & 2 \\ 1 & 1 \end{pmatrix}, \quad \det T = -1, \quad T^{-1} = \begin{pmatrix} -1 & 2 \\ 1 & -1 \end{pmatrix}, \quad A T = \begin{pmatrix} 2 & 6 \\ 2 & 3 \end{pmatrix},$$
$$A' = T^{-1} (A T) = \begin{pmatrix} -2 + 4 & -6 + 6 \\ 2 - 2 & 6 - 3 \end{pmatrix} = \begin{pmatrix} 2 & 0 \\ 0 & 3 \end{pmatrix}.$$
Проверка по определению: $A f_1 = (2, 2)^T = 2 f_1$ и $A f_2 = (6, 3)^T = 3 f_2$, то есть координаты образов в базисе $\mathfrak f$ — $(2, 0)^T$ и $(0, 3)^T$.

*Ответ:* $A' = \begin{pmatrix} 2 & 0 \\ 0 & 3 \end{pmatrix}$.
:::

::: {.problem #prob:lec29:map-change title="замена базисов в обоих пространствах"}
Отображение $\varphi\colon \R^3 \to \R^2$ имеет в стандартных базисах матрицу $A = \begin{pmatrix} 1 & 0 & 1 \\ 0 & 1 & 1 \end{pmatrix}$. Найди его матрицу в паре базисов
$$e_1' = (1, 0, 0)^T, \quad e_2' = (0, 1, 0)^T, \quad e_3' = (1, 1, -1)^T \qquad \text{и} \qquad f_1' = (1, 1)^T, \quad f_2' = (1, -1)^T.$$
:::

::: solution
*Ключ:* $A_{\mathfrak e' \mathfrak f'} = T_2^{-1} A T_1$; произведение $A T_1$ — это образы $e_j'$, записанные столбцами.

$$T_1 = \begin{pmatrix} 1 & 0 & 1 \\ 0 & 1 & 1 \\ 0 & 0 & -1 \end{pmatrix}, \qquad A T_1 = \begin{pmatrix} 1 & 0 & 0 \\ 0 & 1 & 0 \end{pmatrix}.$$
Третий столбец нулевой: $\varphi(e_3') = (1 - 1, \, 1 - 1)^T = 0$. Далее
$$T_2 = \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix}, \quad T_2^{-1} = \frac12 \begin{pmatrix} 1 & 1 \\ 1 & -1 \end{pmatrix}, \quad T_2^{-1} A T_1 = \frac12 \begin{pmatrix} 1 & 1 & 0 \\ 1 & -1 & 0 \end{pmatrix}.$$
Проверка: $\varphi(e_1') = (1, 0)^T = \frac12 f_1' + \frac12 f_2'$ и $\varphi(e_2') = (0, 1)^T = \frac12 f_1' - \frac12 f_2'$.

*Ответ:* $A_{\mathfrak e' \mathfrak f'} = \dfrac12 \begin{pmatrix} 1 & 1 & 0 \\ 1 & -1 & 0 \end{pmatrix}$.
:::

::: {.problem #prob:lec29:kernel-image title="базисы ядра и образа"}
Отображение $\varphi\colon \R^4 \to \R^3$ задано в стандартных базисах матрицей
$$A = \begin{pmatrix} 1 & 2 & 0 & 1 \\ 2 & 4 & 1 & 0 \\ 3 & 6 & 1 & 1 \end{pmatrix}.$$
Найди базисы $\operatorname{Ker} \varphi$ и $\operatorname{Im} \varphi$ и проверь формулу $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = 4$.
:::

::: solution
*Ключ:* ядро — решения $AX = 0$, базис — ФСР; базис образа — столбцы $A$ с номерами ведущих элементов ступенчатого вида.

Вычтем из второй строки удвоенную первую, из третьей — первую и вторую:
$$A \to \begin{pmatrix} 1 & 2 & 0 & 1 \\ 0 & 0 & 1 & -2 \\ 0 & 0 & 0 & 0 \end{pmatrix}.$$
Ранг $2$, ведущие элементы в столбцах $1$ и $3$.

*Ядро.* Свободные неизвестные $x_2$, $x_4$: $x_3 = 2 x_4$, $x_1 = -2 x_2 - x_4$. При $(x_2, x_4) = (1, 0)$ и $(0, 1)$ получаем ФСР
$$u_1 = (-2, 1, 0, 0)^T, \qquad u_2 = (-1, 0, 2, 1)^T.$$
Проверка $u_2$ по строкам $A$: $-1 + 0 + 0 + 1 = 0$, $-2 + 0 + 2 + 0 = 0$, $-3 + 0 + 2 + 1 = 0$.

*Образ.* Базисные столбцы — первый и третий: $(1, 2, 3)^T$, $(0, 1, 1)^T$.

Размерности: $2 + 2 = 4$.

*Ответ:* $\operatorname{Ker} \varphi = \mathcal L((-2, 1, 0, 0)^T, (-1, 0, 2, 1)^T)$, $\operatorname{Im} \varphi = \mathcal L((1, 2, 3)^T, (0, 1, 1)^T)$.
:::

::: {.problem #prob:lec29:existence title="оператор с заданными ядром и образом"}
Существует ли линейный оператор $\varphi$ с указанными ядром и образом? Если да, найди его матрицу в стандартном базисе.

- (а) На $\R^3$: $\operatorname{Ker} \varphi = \mathcal L((1, 1, 0)^T)$, $\operatorname{Im} \varphi = \mathcal L((1, 0, 1)^T, (0, 1, 1)^T)$.
- (б) На $\R^3$: $\operatorname{Ker} \varphi = \operatorname{Im} \varphi$.
- (в) На $\R^2$: $\operatorname{Ker} \varphi = \operatorname{Im} \varphi = \mathcal L(e_1)$.
:::

::: solution
*Ключ:* размерности обязаны удовлетворять формуле $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V$; если удовлетворяют, оператор строим по образам базиса: базис ядра переводим в ноль, а векторы, дополняющие его до базиса $V$, — в базис образа.

(а) Размерности $1 + 2 = 3$ подходят. Дополним $(1, 1, 0)^T$ до базиса векторами $e_1$, $e_3$: определитель
$$\begin{vmatrix} 1 & 1 & 0 \\ 1 & 0 & 0 \\ 0 & 0 & 1 \end{vmatrix} = -1 \ne 0.$$
Зададим $\varphi(1, 1, 0) = 0$, $\varphi(e_1) = (1, 0, 1)^T$, $\varphi(e_3) = (0, 1, 1)^T$. Тогда $\operatorname{Im} \varphi = \mathcal L((1, 0, 1)^T, (0, 1, 1)^T)$ (утверждение [-@prop:lec29:subspaces]), его размерность $2$, поэтому $\dim \operatorname{Ker} \varphi = 1$, и ядро, содержащее $(1, 1, 0)^T$, совпадает с $\mathcal L((1, 1, 0)^T)$. Матрица: $\varphi(e_2) = \varphi((1, 1, 0)^T - e_1) = -(1, 0, 1)^T$, и
$$A = \begin{pmatrix} 1 & -1 & 0 \\ 0 & 0 & 1 \\ 1 & -1 & 1 \end{pmatrix}.$$
Проверка: $A (1, 1, 0)^T = 0$.

(б) Если $\operatorname{Ker} \varphi = \operatorname{Im} \varphi$, то их размерности равны, скажем, $d$, и $2d = 3$. Такого целого $d$ нет.

(в) Размерности $1 + 1 = 2$ подходят. Переведем базис ядра $e_1$ в ноль, а дополняющий вектор $e_2$ — в базис образа $e_1$: $\varphi(e_1) = 0$, $\varphi(e_2) = e_1$. Образ — $\mathcal L(0, e_1) = \mathcal L(e_1)$, и по формуле $\dim \operatorname{Ker} \varphi = 1$, а $e_1 \in \operatorname{Ker} \varphi$.

*Ответ:*

- (а) существует, например $A = \begin{pmatrix} 1 & -1 & 0 \\ 0 & 0 & 1 \\ 1 & -1 & 1 \end{pmatrix}$;
- (б) не существует;
- (в) существует, например $A = \begin{pmatrix} 0 & 1 \\ 0 & 0 \end{pmatrix}$.
:::

# Итоги

- Линейное отображение сохраняет сумму и умножение на скаляр, поэтому переводит ноль в ноль и линейную комбинацию в такую же комбинацию образов. Отображение конечномерного пространства задается образами базиса, и их можно выбрать любыми.
- Матрица отображения в паре базисов: по столбцам — координаты образов базисных векторов. Координаты образа вектора получаются умножением: $[\varphi(x)]^{\mathfrak f} = A_{\mathfrak e \mathfrak f} X^{\mathfrak e}$.
- Оператор, переводящий базис $a_1, \ldots, a_n$ в векторы $b_1, \ldots, b_n$, в исходном базисе имеет матрицу $B C^{-1}$, где столбцы $C$ и $B$ — координаты $a_j$ и $b_j$.
- При замене базиса матрица оператора меняется по правилу $T^{-1} A T$, а матрица отображения — по правилу $T_2^{-1} A T_1$. У квадратичной формы правило другое: $T^T A T$.
- Ядро — подпространство векторов, переходящих в ноль; образ — подпространство всех значений. В координатах ядро — решения $AX = 0$, а базис образа дают базисные столбцы $A$.
- Если $\dim V_1 < \infty$, то $\dim \operatorname{Ker} \varphi + \dim \operatorname{Im} \varphi = \dim V_1$. Для оператора конечномерного пространства отсюда следует, что инъективность, сюръективность и $\det A \ne 0$ равносильны. Прямую сумму ядро и образ при этом образуют не всегда.
