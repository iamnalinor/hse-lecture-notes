---
course: discrete
lecture: 15
date: 2026-12-18
title: Упорядоченные пары. Декартово произведение
topic: sets
synced: [lecture]
---

# Контекст

В лекции 14 из объединения и выделения построены операции над множествами, а их свойства собраны в тождества алгебры множеств (теорема [-@thm:lec14:identities]). Все построенные до сих пор множества не помнят порядка элементов: $\{a, b\} = \{b, a\}$ (пример [-@ex:lec13:repeat]). А для точки плоскости, решения системы с двумя неизвестными или пары «делитель — делимое» порядок важен: $(1, 2) \ne (2, 1)$, и в лекции 12 решение системы сравнений уже было кортежем чисел. Эта лекция строит упорядоченную пару из одних множеств, а из пар — декартово произведение, кортежи и декартовы степени; это строительный материал для следующей лекции, где бинарное отношение будет подмножеством $A \times B$, а затем и функция — отношением особого вида.

# После прочтения ты сможешь

- проверять, равны ли две упорядоченные пары, записывать пару как множество, построенное из её компонент, и восстанавливать компоненты по такому множеству;
- сравнивать кортежи покомпонентно, выписывать элементы произведения нескольких множеств и различать расстановки скобок;
- описывать фигуру на плоскости, заданную операциями над произведениями подмножеств прямой;
- доказывать и опровергать тождества с $\times$, $\cup$, $\cap$, $\setminus$, не забывая о случае пустого множителя;
- решать задачи «может ли быть …» про пары, где пара — обычное множество, которое может быть и элементом, и подмножеством.

# Теория

## Упорядоченные пары {#sec:lec15:pairs}

Во многих разделах математики нужны упорядоченные «пары», «тройки» и так далее. Точки плоскости отождествляют с координатами, и порядок важен: $(0, 1)$ и $(1, 0)$ — разные точки. Множества же порядка не помнят: $\{2, 3\} = \{3, 2\}$ (пример [-@ex:lec13:repeat]). Тем не менее упорядоченную пару можно смоделировать множеством.

::: {.definition #def:lec15:pair title="упорядоченная пара"}
*Упорядоченной парой* множеств $a$ и $b$ называется множество
$$(a, b) := \{\{a\}, \{a, b\}\}.$$
Это определение пары по Куратовскому.
:::

Идея: $\{a\}$ отмечает, какой элемент первый, а $\{a, b\}$ сообщает, из каких элементов пара состоит. Пример: $(1, 2) = \{\{1\}, \{1, 2\}\}$, $(2, 1) = \{\{2\}, \{1, 2\}\}$ — это разные множества, так как $\{1\} \in (1, 2)$, а $\{1\} \notin (2, 1)$. Вырожденный случай: $(a, a) = \{\{a\}, \{a, a\}\} = \{\{a\}\}$.

От пары требуется одно: равные пары должны иметь равные первые и равные вторые компоненты. Более простая конструкция $\{a, \{b\}\}$ этого не обеспечивает: $\{\{1\}, \{2\}\}$ получается и при $a = \{1\}$, $b = 2$, и при $a = \{2\}$, $b = 1$, хотя $\{1\} \ne \{2\}$. Пара по Куратовскому этим свойством обладает.

::: {.lemma #lem:lec15:pair title="критерий равенства пар"}
Для всех $a$, $b$, $c$, $d$: $(a, b) = (c, d) \iff a = c \wedge b = d$.
:::

::: proof
*Идея:* сравнить элементы обеих частей, следя за вырожденным случаем, когда «двухэлементное» множество одноэлементно.

«$\Leftarrow$»: равные множества взаимозаменяемы, поэтому из $(a, b) = (a, b)$, $a = c$, $b = d$ получаем $(a, b) = (c, d)$.

«$\Rightarrow$». Пусть $\{\{a\}, \{a, b\}\} = \{\{c\}, \{c, d\}\}$.

*Шаг 1: $a = c$.* Так как $\{a\}$ — элемент левой части, $\{a\} = \{c\}$ или $\{a\} = \{c, d\}$. В обоих случаях $c \in \{a\}$, то есть $c = a$.

*Шаг 2: $b = d$.* Так как $\{a, b\}$ — элемент левой части, $\{a, b\} = \{c\}$ или $\{a, b\} = \{c, d\}$.

- Если $\{a, b\} = \{c\}$, то $b \in \{c\}$, и $b = c = a$. Тогда левая часть равна $\{\{a\}\}$, и элемент $\{c, d\} = \{a, d\}$ правой части равен $\{a\}$, откуда $d = a = b$ (замечание [-@rem:lec13:pair-collapse]).
- Если $\{a, b\} = \{c, d\} = \{a, d\}$, то $b \in \{a, d\}$, то есть $b = d$ или $b = a$. В первом случае всё доказано. Во втором $\{a, d\} = \{a, b\} = \{a\}$, откуда $d = a = b$ — снова по замечанию [-@rem:lec13:pair-collapse].
:::

::: {.corollary #cor:lec15:pair-swap title="перестановка компонент"}
Для всех $a$, $b$: $(a, b) = (b, a) \iff a = b$.
:::

::: proof
По лемме [-@lem:lec15:pair] $(a, b) = (b, a) \iff a = b \wedge b = a \iff a = b$.
:::

Пример: $(\varnothing, \{\varnothing\}) \ne (\{\varnothing\}, \varnothing)$, так как $\varnothing \ne \{\varnothing\}$.

::: {.example #ex:lec15:components}
Компоненты пары восстанавливаются по ней как по множеству операциями из лекции 14: $\bigcup (a, b) = \{a\} \cup \{a, b\} = \{a, b\}$ и $\bigcap (a, b) = \{a\} \cap \{a, b\} = \{a\}$. Значит, первая компонента — единственный элемент $\bigcap (a, b)$, а вторая — элемент $\bigcup (a, b)$, отличный от первой, или сама первая, если $\bigcup (a, b)$ одноэлементно.

*На примере:* дано $z = \{\{\varnothing\}, \{\varnothing, \{\{\varnothing\}\}\}\}$; является ли $z$ парой и каковы её компоненты?

$\bigcap z = \{\varnothing\}$, поэтому первая компонента $a = \varnothing$; $\bigcup z = \{\varnothing, \{\{\varnothing\}\}\}$, и отличный от $\varnothing$ элемент — $b = \{\{\varnothing\}\}$.

Проверка:
$$(\varnothing, \{\{\varnothing\}\}) = \{\{\varnothing\}, \{\varnothing, \{\{\varnothing\}\}\}\} = z,$$
то есть $z$ — пара $(\varnothing, \{\{\varnothing\}\})$.

Это понадобится в лекции 16: по множеству пар $R$ множество всех компонент — это $\bigcup\bigcup R$.
:::

Чтобы получить множество всех пар аксиомой выделения, нужно объемлющее множество, в котором все эти пары лежат.

::: {.lemma #lem:lec15:pair-pp title="где лежит пара"}
Если $a, b \in X$, то $(a, b) \in \mathcal{P}(\mathcal{P}(X))$.
:::

::: proof
Из $a, b \in X$ следует $\{a\} \subseteq X$ и $\{a, b\} \subseteq X$, то есть $\{a\}, \{a, b\} \in \mathcal{P}(X)$. Поэтому $(a, b) = \{\{a\}, \{a, b\}\} \subseteq \mathcal{P}(X)$, а это и значит $(a, b) \in \mathcal{P}(\mathcal{P}(X))$.
:::

Например, при $X = \{1, 2\}$ пара $(1, 2) = \{\{1\}, \{1, 2\}\}$ состоит из двух элементов множества $\mathcal{P}(X) = \{\varnothing, \{1\}, \{2\}, \{1, 2\}\}$.

## Декартово произведение {#sec:lec15:product}

::: {.definition #def:lec15:product title="декартово произведение"}
*Декартовым произведением* множеств $A$ и $B$ называется множество
$$A \times B := \{z \in \mathcal{P}(\mathcal{P}(A \cup B)) \mid \exists a \in A\ \exists b \in B\ z = (a, b)\}.$$
:::

Множество существует по аксиоме выделения (аксиома [-@ax:lec13:specification]). Объемлющее множество $\mathcal{P}(\mathcal{P}(A \cup B))$ требуется аксиомой, но дальше о нём можно забыть.

::: {.lemma #lem:lec15:product-elements title="элементы произведения"}
Для каждого $z$
$$z \in A \times B \iff \exists x\, \exists y\, (z = (x, y) \wedge x \in A \wedge y \in B).$$
:::

::: proof
«$\Rightarrow$» — по определению $A \times B$.

«$\Leftarrow$»: пусть $z = (x, y)$, $x \in A$, $y \in B$. Нужно проверить только, что $z \in \mathcal{P}(\mathcal{P}(A \cup B))$. Так как $x, y \in A \cup B$, это следует из леммы [-@lem:lec15:pair-pp] при $X = A \cup B$.
:::

Отсюда менее точная, но удобная запись $A \times B = \{(a, b) \mid a \in A,\ b \in B\}$. Если $A$ и $B$ — подмножества прямой, $A \times B$ изображается частью плоскости (рис. [-@fig:lec15:product-union]).

::: {.lemma #lem:lec15:product-coord title="компоненты пары из произведения"}
$(u, v) \in A \times B \iff u \in A \wedge v \in B$.
:::

::: proof
«$\Rightarrow$»: по лемме [-@lem:lec15:product-elements] $(u, v) = (x, y)$ для некоторых $x \in A$, $y \in B$. По критерию равенства пар (лемма [-@lem:lec15:pair]) $u = x$ и $v = y$, поэтому $u \in A$ и $v \in B$.

«$\Leftarrow$» — лемма [-@lem:lec15:product-elements] при $x = u$, $y = v$.
:::

Например, $(1, 3) \notin \{1, 2\} \times \{1, 2\}$, так как $3 \notin \{1, 2\}$.

Импликация «$\Rightarrow$» держится на критерии равенства пар. «Сумма» $A + B := \{a + b \mid a \in A,\ b \in B\}$ числовых множеств таким свойством не обладает: $2 + 3 = 4 + 1 \in \{1, 4, 0\} + \{5, 1\}$, хотя $2 \notin \{1, 4, 0\}$ и $3 \notin \{5, 1\}$.

::: {.example #ex:lec15:product-empty}
$A \times \varnothing = \varnothing$ для любого $A$: если $z \in A \times \varnothing$, то $z = (a, b)$ и $b \in \varnothing$ для некоторых $a$, $b$, что невозможно. Так же $\varnothing \times A = \varnothing$.
:::

::: {.example #ex:lec15:product-noncomm}
$A \times B$ не обязано равняться $B \times A$. Для $A = \{\varnothing\}$, $B = \{\{\varnothing\}\}$ имеем $A \times B = \{(\varnothing, \{\varnothing\})\}$ и $B \times A = \{(\{\varnothing\}, \varnothing)\}$, а $(\varnothing, \{\varnothing\}) \ne (\{\varnothing\}, \varnothing)$ по следствию [-@cor:lec15:pair-swap], так как $\varnothing \ne \{\varnothing\}$.
:::

::: {.example #ex:lec15:finite-product}
$\{1, 2, 3\} \times \{1, 2\} = \{(1, 1), (1, 2), (2, 1), (2, 2), (3, 1), (3, 2)\}$ — шесть пар; удобно представлять их точками сетки: первая компонента — по горизонтали, вторая — по вертикали (рис. [-@fig:lec15:examples], слева). Каждый из трех столбцов сетки содержит две точки, поэтому у произведения конечных множеств из $m$ и $n$ элементов ровно $mn$ элементов — отсюда и название «произведение». Строго это докажем в лекции о подсчете.

Произведение $\{1, 2\} \times \{1, 2, 3\}$ — тоже шесть пар, но другое множество: $(1, 3)$ лежит в нём и не лежит в первом, так как $3 \notin \{1, 2\}$ (лемма [-@lem:lec15:product-coord]).
:::

::: {.example #ex:lec15:product-union}
Для любых $A$, $B$, $C$: $(A \cup B) \times C = (A \times C) \cup (B \times C)$.

*Решение.* Для каждого $z$ по лемме [-@lem:lec15:product-elements]
$$\begin{aligned}
z \in (A \cup B) \times C
&\iff \exists x\, \exists y\, \bigl(z = (x, y) \wedge x \in A \cup B \wedge y \in C\bigr)\\
&\iff \exists x\, \exists y\, \bigl(z = (x, y) \wedge (x \in A \vee x \in B) \wedge y \in C\bigr)\\
&\iff \exists x\, \exists y\, \bigl((z = (x, y) \wedge x \in A \wedge y \in C)\\
&\qquad\qquad\quad {}\vee (z = (x, y) \wedge x \in B \wedge y \in C)\bigr)\\
&\iff \exists x\, \exists y\, (z = (x, y) \wedge x \in A \wedge y \in C)\\
&\qquad {}\vee \exists x\, \exists y\, (z = (x, y) \wedge x \in B \wedge y \in C)\\
&\iff z \in A \times C \vee z \in B \times C\\
&\iff z \in (A \times C) \cup (B \times C).
\end{aligned}$$

В третьей строке использована дистрибутивность $\wedge$ относительно $\vee$, в четвертой $\exists$ переставлен с $\vee$ (замечание [-@rem:lec02:distribute]). Для отрезков на прямой это два прямоугольника в одном ряду (рис. [-@fig:lec15:product-union]).
:::

```{.tikz #fig:lec15:product-union caption="Множество $(A \cup B) \times C$ для отрезков $A$, $B$ на оси $x$ и $C$ на оси $y$ состоит из двух прямоугольников: $A \times C$ и $B \times C$"}
\begin{tikzpicture}[x=0.95cm, y=0.8cm]
  \draw[-{Stealth}] (-0.3,0) -- (6.2,0) node[right] {$x$};
  \draw[-{Stealth}] (0,-0.3) -- (0,3.2) node[above] {$y$};
  \fill[nbblue!35] (1,1) rectangle (2.5,2.4);
  \fill[nbred!30] (3.5,1) rectangle (5.5,2.4);
  \draw[thick] (1,1) rectangle (2.5,2.4); \draw[thick] (3.5,1) rectangle (5.5,2.4);
  \node[font=\small] at (1.75,1.7) {$A \times C$};
  \node[font=\small] at (4.5,1.7) {$B \times C$};
  \draw[aux] (1,0) -- (1,1); \draw[aux] (2.5,0) -- (2.5,1); \draw[aux] (3.5,0) -- (3.5,1); \draw[aux] (5.5,0) -- (5.5,1);
  \draw[aux] (0,1) -- (1,1); \draw[aux] (0,2.4) -- (1,2.4);
  \draw[aux] (2.5,1) -- (3.5,1); \draw[aux] (2.5,2.4) -- (3.5,2.4);
  \draw[very thick, nbblue] (1,0) -- (2.5,0) node[midway, below] {$A$};
  \draw[very thick, nbred] (3.5,0) -- (5.5,0) node[midway, below] {$B$};
  \draw[very thick, nbgreen] (0,1) -- (0,2.4) node[midway, left] {$C$};
\end{tikzpicture}
```

::: {.example #ex:lec15:product-cap}
Для любых $A$, $B$, $C$, $D$: $(A \times B) \cap (C \times D) = (A \cap C) \times (B \cap D)$.

*Решение.* «$\subseteq$»: пусть $z \in (A \times B) \cap (C \times D)$. Из $z \in A \times B$ получаем $z = (a, b)$ с $a \in A$, $b \in B$. Из $(a, b) \in C \times D$ по лемме [-@lem:lec15:product-coord] $a \in C$, $b \in D$. Итак, $a \in A \cap C$, $b \in B \cap D$, и $z = (a, b) \in (A \cap C) \times (B \cap D)$.

«$\supseteq$»: если $z = (x, y)$ с $x \in A \cap C$, $y \in B \cap D$, то $x \in A$, $y \in B$ дают $z \in A \times B$, а $x \in C$, $y \in D$ — $z \in C \times D$.

На рис. [-@fig:lec15:product] отрезки $A$ и $C$ не пересекаются, поэтому $A \cap C = \varnothing$ и $(A \times B) \cap (C \times D) = \varnothing$ — «прямоугольник» с пустой стороной. Если бы отрезки $A$ и $C$ (и $B$ и $D$) перекрывались, пересечение прямоугольников было бы прямоугольником $(A \cap C) \times (B \cap D)$.
:::

```{.tikz #fig:lec15:product caption="Произведения отрезков на плоскости: $A \times B$ и $C \times D$ закрашены; $(A \cup C) \times (B \cup D)$ содержит еще два пунктирных квадрата, поэтому оно больше $(A \times B) \cup (C \times D)$"}
\begin{tikzpicture}[x=1.05cm, y=1.05cm]
  \draw[-{Stealth}] (-0.3,0) -- (5.2,0) node[right] {$x$};
  \draw[-{Stealth}] (0,-0.3) -- (0,4.2) node[above] {$y$};
  \fill[nbblue!35] (1,1) rectangle (2,2);
  \fill[nbred!30] (3,3) rectangle (4,4);
  \draw[thick] (1,1) rectangle (2,2); \draw[thick] (3,3) rectangle (4,4);
  \draw[dashed] (3,1) rectangle (4,2); \draw[dashed] (1,3) rectangle (2,4);
  \node[font=\scriptsize] at (1.5,1.5) {$A \times B$};
  \node[font=\scriptsize] at (3.5,3.5) {$C \times D$};
  \node[nbgray, font=\scriptsize] at (3.5,1.5) {$C \times B$};
  \node[nbgray, font=\scriptsize] at (1.5,3.5) {$A \times D$};
  \draw[very thick, nbblue] (1,0) -- (2,0) node[midway, below] {$A$};
  \draw[very thick, nbred] (3,0) -- (4,0) node[midway, below] {$C$};
  \draw[very thick, nbblue] (0,1) -- (0,2) node[midway, left] {$B$};
  \draw[very thick, nbred] (0,3) -- (0,4) node[midway, left] {$D$};
  \draw[aux] (1,0) -- (1,1); \draw[aux] (2,0) -- (2,1); \draw[aux] (3,0) -- (3,1); \draw[aux] (4,0) -- (4,1);
  \draw[aux] (0,1) -- (1,1); \draw[aux] (0,2) -- (1,2); \draw[aux] (0,3) -- (1,3); \draw[aux] (0,4) -- (1,4);
\end{tikzpicture}
```

::: {.remark #rem:lec15:product-union tag="частое заблуждение"}
«*Раз $(A \times B) \cap (C \times D) = (A \cap C) \times (B \cap D)$, то и $(A \times B) \cup (C \times D) = (A \cup C) \times (B \cup D)$.*» Нет. На рис. [-@fig:lec15:product] при $A = B = [1, 2]$, $C = D = [3, 4]$ правая часть — четыре квадрата, а левая — только два закрашенных: точка $(1, 3)$ лежит в $(A \cup C) \times (B \cup D)$, но не в объединении.

Конечный пример: $A = B = \{1\}$, $C = D = \{2\}$ — пара $(1, 2)$ справа есть, слева нет. Верно только включение «$\subseteq$».

Если второй множитель у произведений общий, равенство верно (пример [-@ex:lec15:product-union]).
:::

::: {.example #ex:lec15:cancel}
Пусть $C \ne \varnothing$. Тогда $A \times C \subseteq B \times C \iff A \subseteq B$.

*Решение.* «$\Rightarrow$»: пусть $A \times C \subseteq B \times C$ и $a \in A$. *Здесь нужна непустота:* так как $C \ne \varnothing$, есть $c_0 \in C$. Тогда $(a, c_0) \in A \times C \subseteq B \times C$, и по лемме [-@lem:lec15:product-coord] $a \in B$.

«$\Leftarrow$»: если $A \subseteq B$, то по лемме [-@lem:lec14:subset-equiv] $A = A \cap B$, и по примеру [-@ex:lec15:product-cap]
$$A \times C = (A \cap B) \times (C \cap C) = (A \times C) \cap (B \times C) \subseteq B \times C.$$
:::

::: {.remark #rem:lec15:cancel-empty tag="корнер-кейс"}
Без условия $C \ne \varnothing$ первая импликация неверна: $\R \times \varnothing = \varnothing = \N \times \varnothing$ (пример [-@ex:lec15:product-empty]), но $\R \not\subseteq \N$. На пустое множество, как и на ноль в равенстве $a \cdot 0 = b \cdot 0$, «сокращать» нельзя.
:::

## Кортежи {#sec:lec15:tuples}

Точка пространства задается тремя числами, решение системы с $k$ неизвестными — $k$ числами. Новой конструкции для таких наборов не нужно: тройка — это пара, первая компонента которой сама пара.

::: {.definition #def:lec15:tuple title="кортеж"}
Пусть $n \ge 2$. *Кортеж* (упорядоченная $n$-ка, набор длины $n$, $n$-tuple) из множеств $a_1, \dots, a_n$ при $n = 2$ — это пара $(a_1, a_2)$, а дальше
$$(a_1, \dots, a_n, a_{n+1}) := ((a_1, \dots, a_n), a_{n+1}).$$
Множества $a_i$ называются *компонентами* (координатами) кортежа.
:::

Например, $(a, b, c) = ((a, b), c)$ и $(a, b, c, d) = ((a, b, c), d) = (((a, b), c), d)$.

::: {.lemma #lem:lec15:tuple title="критерий равенства кортежей"}
Для любого $n \ge 2$: $(a_1, \dots, a_n) = (b_1, \dots, b_n) \iff a_i = b_i$ при всех $i \in \{1, \dots, n\}$.
:::

::: proof
Индукция по $n$. *База* $n = 2$ — критерий равенства пар (лемма [-@lem:lec15:pair]).

*Переход* от $n$ к $n + 1$. По определению кортежа и лемме [-@lem:lec15:pair]
$$\begin{aligned}
&(a_1, \dots, a_{n+1}) = (b_1, \dots, b_{n+1})\\
&\quad \iff ((a_1, \dots, a_n), a_{n+1}) = ((b_1, \dots, b_n), b_{n+1})\\
&\quad \iff (a_1, \dots, a_n) = (b_1, \dots, b_n) \wedge a_{n+1} = b_{n+1}.
\end{aligned}$$
По предположению индукции первое равенство справа равносильно $a_i = b_i$ при всех $i \le n$.
:::

При $n = 3$ это два шага: из $(a_1, a_2, a_3) = (b_1, b_2, b_3)$ получаем $(a_1, a_2) = (b_1, b_2)$ и $a_3 = b_3$, а из первого равенства — $a_1 = b_1$ и $a_2 = b_2$.

Произведение нескольких множеств должно состоять из кортежей, поэтому скобки в нём тоже ставим слева.

::: {.definition #def:lec15:product-n title="произведение нескольких множеств"}
Для $n \ge 2$
$$A_1 \times \ldots \times A_n \times A_{n+1} := (A_1 \times \ldots \times A_n) \times A_{n+1}.$$
:::

Например, $A_1 \times A_2 \times A_3 = (A_1 \times A_2) \times A_3$. Договоренность нужна, потому что произведение не ассоциативно: элементы $(A \times B) \times C$ — пары $((a, b), c)$, а элементы $A \times (B \times C)$ — пары $(a, (b, c))$.

При $A = B = C = \{\varnothing\}$ первое множество — $\{((\varnothing, \varnothing), \varnothing)\}$, второе — $\{(\varnothing, (\varnothing, \varnothing))\}$, а эти пары различны по лемме [-@lem:lec15:pair]: их первые компоненты $(\varnothing, \varnothing) = \{\{\varnothing\}\}$ и $\varnothing$ не равны.

Совпадают обе расстановки скобок, например, когда один из множителей пуст: тогда обе части равны $\varnothing$.

::: {.lemma #lem:lec15:product-n title="элементы произведения нескольких множеств"}
Для любого $n \ge 2$ и любых $A_1, \dots, A_n$:

1. $z \in A_1 \times \ldots \times A_n$ тогда и только тогда, когда $z = (x_1, \dots, x_n)$ для некоторых $x_1 \in A_1, \dots, x_n \in A_n$;
2. $(b_1, \dots, b_n) \in A_1 \times \ldots \times A_n \iff b_1 \in A_1 \wedge \ldots \wedge b_n \in A_n$.
:::

::: proof
*Пункт 1.* Индукция по $n$. База $n = 2$ — лемма [-@lem:lec15:product-elements].

Переход от $n$ к $n + 1$. По той же лемме $z \in (A_1 \times \ldots \times A_n) \times A_{n+1}$ равносильно тому, что $z = (u, x_{n+1})$ для некоторых $u \in A_1 \times \ldots \times A_n$ и $x_{n+1} \in A_{n+1}$. По предположению индукции такие $u$ — это в точности кортежи $(x_1, \dots, x_n)$ с $x_i \in A_i$, а $((x_1, \dots, x_n), x_{n+1}) = (x_1, \dots, x_{n+1})$ по определению.

*Пункт 2.* «$\Rightarrow$»: по пункту 1 $(b_1, \dots, b_n) = (x_1, \dots, x_n)$ с $x_i \in A_i$, и по критерию равенства кортежей (лемма [-@lem:lec15:tuple]) $b_i = x_i \in A_i$. «$\Leftarrow$» — пункт 1 при $x_i = b_i$.
:::

Например, $\{1\} \times \{2, 3\} \times \{4\} = \{(1, 2, 4), (1, 3, 4)\}$.

## Декартова степень {#sec:lec15:power}

Как для чисел, можно определить степени относительно декартова произведения.

::: {.definition #def:lec15:power title="декартова степень"}
Для множества $A$ положим

- $A^0 := \{\varnothing\}$;
- $A^1 := A$;
- $A^{n+1} := A^n \times A$ при $n \ge 1$.
:::

Так, $A^2 = A \times A$, $A^3 = (A \times A) \times A = A \times A \times A$. При $n \ge 2$ степень $A^n$ — множество кортежей длины $n$ из элементов $A$ (лемма [-@lem:lec15:product-n]). В $A^0$ ровно один элемент, как $x^0 = 1$ для чисел. Например, $\R^2 = \R \times \R$ — координатная плоскость, $\R^3 = (\R \times \R) \times \R$.

::: {.remark #rem:lec15:r3 title="почему скобки слева"}
По определению $\R^3 = \R \times \R \times \R = (\R \times \R) \times \R = \R^2 \times \R$: точка пространства $(x, y, z) = ((x, y), z)$ — это точка плоскости $(x, y)$ и высота $z$. Поэтому произведение фигуры на плоскости и множества на прямой — фигура в пространстве. Круг $K = \{(x, y) \in \R^2 \mid x^2 + y^2 \le 1\}$, умноженный на отрезок $[0, 2]$, — сплошной цилиндр высоты $2$ (рис. [-@fig:lec15:examples], справа); окружность, умноженная на тот же отрезок, — его боковая поверхность; квадрат $[0, 1]^2$, умноженный на $[0, 1]$, — куб $[0, 1]^3$.
:::

```{.tikz #fig:lec15:examples caption="Слева: $\\{1, 2, 3\\} \\times \\{1, 2\\}$ — шесть точек сетки. Справа: круг $K$ радиуса $1$ с центром в начале координат в плоскости $z = 0$, отрезок $B = [0, 2]$ на оси $z$ и произведение $K \\times B \\subseteq \\R^2 \\times \\R = \\R^3$ — цилиндр с осью $z$; невидимые линии пунктиром"}
\begin{tikzpicture}
  \begin{scope}
    \draw[-{Stealth}] (-0.2,0) -- (3.6,0) node[right] {\small $1$-я};
    \draw[-{Stealth}] (0,-0.2) -- (0,2.6) node[above] {\small $2$-я};
    \foreach \i in {1,2,3} { \draw (\i,0.07) -- (\i,-0.07) node[below] {\small $\i$}; }
    \foreach \j in {1,2} { \draw (0.07,\j) -- (-0.07,\j) node[left] {\small $\j$}; }
    \foreach \i in {1,2,3} { \foreach \j in {1,2} { \fill[nbblue] (\i,\j) circle (2.2pt); } }
    \node[font=\scriptsize, above right] at (3,2) {$(3, 2)$};
    \node[font=\scriptsize, below right] at (1,1) {$(1, 1)$};
  \end{scope}
  \begin{scope}[xshift=7.2cm, yshift=0.9cm]
    \fill[nbblue!22] (-1,0) -- (-1,2) arc (180:360:1 and 0.35) -- (1,0) arc (0:-180:1 and 0.35) -- cycle;
    \fill[nbblue!40] (0,2) ellipse (1 and 0.35);
    \draw[thick, dashed] (1,0) arc (0:180:1 and 0.35);
    \draw[dashed] (0,0) -- (1,0);
    \draw[dashed] (0,0) -- (-0.38,-0.32);
    \draw[very thick, nbred] (0,0) -- (0,2);
    \node[nbred, font=\small] at (0.22,1.05) {$B$};
    \draw[thick] (0,2) ellipse (1 and 0.35);
    \draw[thick] (-1,0) -- (-1,2); \draw[thick] (1,0) -- (1,2);
    \draw[thick] (-1,0) arc (180:360:1 and 0.35);
    \draw[-{Stealth}] (0,2) -- (0,3.2) node[above] {$z$};
    \draw[-{Stealth}] (1,0) -- (2.8,0) node[right] {$y$};
    \draw[-{Stealth}] (-0.38,-0.32) -- (-1.3,-1.1) node[below left] {$x$};
    \draw[nbgray] (0.35,-0.12) -- (1.5,-0.75) node[right, black] {$K$ (дно)};
    \draw[nbgray] (0.75,1.4) -- (1.6,1.8) node[right, black] {$K \times B$};
  \end{scope}
\end{tikzpicture}
```

::: {.remark #rem:lec15:power0 tag="корнер-кейс"}
Продолжить равенство $A^{n+1} = A^n \times A$ на $n = 0$ в общем случае нельзя: $A^0 \times A$ состоит из пар $(\varnothing, a)$, а не из элементов $A$. При $A = \varnothing$ обе части пусты, но уже для $A = \{\varnothing\}$ получаем
$$A^0 \times A = \{(\varnothing, \varnothing)\} = \{\{\{\varnothing\}\}\} \ne \{\varnothing\} = A^1.$$
Поэтому $A^1$ задается отдельно.

При этом $\varnothing^0 = \{\varnothing\}$ — одноэлементное множество, а $\varnothing^n = \varnothing$ при $n \ge 1$ (пример [-@ex:lec15:product-empty]): как $0^0 = 1$ и $0^n = 0$.
:::

::: {.remark #rem:lec15:tuples-strings title="кортежи и последовательности"}
Кортеж — модель конечной последовательности: он строится слева направо, вкладыванием в пары, а критерий равенства кортежей не постулируется, а доказывается из определения пары. Так, решение системы сравнений с неизвестными $x_1, \dots, x_k$ из лекции 12 — кортеж $(x_1, \dots, x_k) \in \Z^k$.
:::

# Практика

::: {.problem #prob:lec15:recover-pair}
Восстанови компоненты упорядоченной пары $z = \{\{3, 5\}, \{5\}\}$.
:::

::: solution
По примеру [-@ex:lec15:components] первая компонента определяется из $\bigcap z = \{5\}$, поэтому она равна $5$. Из $\bigcup z = \{3, 5\}$ получаем вторую компоненту $3$. Проверка по определению пары: $(5, 3) = \{\{5\}, \{5, 3\}\} = z$.

*Ответ:* $(5, 3)$.
:::

::: {.problem #prob:lec15:pair-trick}
Может ли быть так, что $R \subseteq A \times B$ и одновременно $R \in A \times B$?
:::

::: solution
*Ключ:* разобрать, как устроено $R$. Из $R \in A \times B$ следует $R = (a, b) = \{\{a\}, \{a, b\}\}$ с $a \in A$, $b \in B$. Чтобы было $R \subseteq A \times B$, элементы $\{a\}$ и $\{a, b\}$ должны быть парами. Одноэлементная пара — это $(c, c) = \{\{c\}\}$ (вырожденный случай после определения [-@def:lec15:pair]), поэтому $a = \{c\}$. Проще всего взять $b = a$ и $c = \varnothing$: тогда $a = b = \{\varnothing\}$ и $R = (a, a) = \{\{a\}\} = \{\{\{\varnothing\}\}\}$.

Проверка для $A = B = \{\varnothing, \{\varnothing\}\}$. $R \in A \times B$, так как $R = (\{\varnothing\}, \{\varnothing\})$ и $\{\varnothing\} \in A$, $\{\varnothing\} \in B$.

$R \subseteq A \times B$, так как единственный элемент $R$ — множество $\{\{\varnothing\}\} = (\varnothing, \varnothing)$, а $\varnothing \in A$, $\varnothing \in B$.

Пример показывает, что «пара» — не особый тип объекта, а обычное множество, которое может одновременно быть и элементом, и подмножеством произведения.

*Ответ:* Да. Например, $A = B = \{\varnothing, \{\varnothing\}\}$ и $R = (\{\varnothing\}, \{\varnothing\}) = \{\{\{\varnothing\}\}\}$.
:::

::: {.problem #prob:lec15:triples}
Найди все вещественные $x$, $y$, для которых $(x + y, 1, x) = (3, y, 2)$.
:::

::: solution
*Ключ:* по критерию равенства кортежей (лемма [-@lem:lec15:tuple]) одно равенство троек заменяется системой из трех равенств: $x + y = 3$, $1 = y$, $x = 2$. Второе и третье дают $y = 1$, $x = 2$, и первое при этом выполнено: $2 + 1 = 3$.

*Ответ:* $x = 2$, $y = 1$.
:::

::: {.problem #prob:lec15:product-list}
Выпиши все элементы множества $\{1, 2\} \times \{3\} \times \{1, 2\}$, у которых первая и третья компоненты различны.
:::

::: solution
По лемме [-@lem:lec15:product-n] элементы произведения — тройки $(x_1, x_2, x_3)$ с $x_1 \in \{1, 2\}$, $x_2 \in \{3\}$, $x_3 \in \{1, 2\}$: $(1, 3, 1)$, $(1, 3, 2)$, $(2, 3, 1)$, $(2, 3, 2)$. Условию $x_1 \ne x_3$ удовлетворяют вторая и третья.

*Ответ:* $(1, 3, 2)$ и $(2, 3, 1)$.
:::

::: {.problem #prob:lec15:brackets}
Докажи, что $(a, (b, c)) \ne ((a, b), c)$ для любых $a$, $b$, $c$.
:::

::: solution
Пусть $(a, (b, c)) = ((a, b), c)$. По лемме [-@lem:lec15:pair] первые компоненты равны: $a = (a, b) = \{\{a\}, \{a, b\}\}$.

*Ключ:* получилось, что $a$ лежит внутри самого себя на два уровня глубже: $a \in \{a\} \in (a, b) = a$. Это дает бесконечную цепочку $a \ni \{a\} \ni a \ni \{a\} \ni \dots$, запрещенную аксиомой [-@ax:lec13:foundation].
:::

::: {.problem #prob:lec15:loop-pair}
Существуют ли множества $x$ и $y$, для которых $(x, \{x\}) = (\{y\}, y)$?
:::

::: solution
По лемме [-@lem:lec15:pair] равенство пар означает $x = \{y\}$ и $\{x\} = y$.

*Ключ:* подставить одно в другое и получить «петлю» по $\in$. Тогда $x = \{y\} = \{\{x\}\}$, поэтому $\{x\} \in x$, а $x \in \{x\}$. Получаем бесконечную цепочку $x \ni \{x\} \ni x \ni \{x\} \ni \dots$, запрещенную аксиомой [-@ax:lec13:foundation].

*Ответ:* Нет.
:::

::: {.problem #prob:lec15:commute}
Докажи, что $A \times B = B \times A$ тогда и только тогда, когда $A = B$, или $A = \varnothing$, или $B = \varnothing$.
:::

::: solution
«$\Leftarrow$»: при $A = B$ обе части совпадают по принципу замены; если один из множителей пуст, обе части равны $\varnothing$ (пример [-@ex:lec15:product-empty]).

«$\Rightarrow$»: пусть $A \times B = B \times A$, $A \ne \varnothing$ и $B \ne \varnothing$; докажем $A \subseteq B$. Возьмем $a \in A$.

*Ключ:* непустота $B$ нужна, чтобы составить пару: возьмем $b \in B$; тогда $(a, b) \in A \times B = B \times A$, и по лемме [-@lem:lec15:product-coord] $a \in B$.

Включение $B \subseteq A$ — так же, с парой $(b, a)$, $a \in A$.

Без условия непустоты вывод неверен: $\{1\} \times \varnothing = \varnothing = \varnothing \times \{1\}$, хотя $\{1\} \ne \varnothing$.
:::

::: {.problem #prob:lec15:minus}
- (а) Докажи, что $A \times (B \setminus C) = (A \times B) \setminus (A \times C)$.
- (б) Найди $([0, 2] \times [0, 1]) \setminus ([0, 2] \times [\frac12, 3])$ и опиши его как фигуру на плоскости.
:::

::: solution
(а) «$\subseteq$»: пусть $z \in A \times (B \setminus C)$, то есть $z = (a, x)$ с $a \in A$, $x \in B$, $x \notin C$. Тогда $z \in A \times B$. Если бы $z \in A \times C$, то по лемме [-@lem:lec15:product-coord] $x \in C$; значит, $z \notin A \times C$.

«$\supseteq$»: пусть $z \in A \times B$ и $z \notin A \times C$. Тогда $z = (a, x)$ с $a \in A$, $x \in B$.

*Ключ:* $x \notin C$, иначе $(a, x) \in A \times C$. Поэтому $x \in B \setminus C$ и $z \in A \times (B \setminus C)$.

(б) По тождеству с $A = [0, 2]$, $B = [0, 1]$, $C = [\frac12, 3]$ получаем $[0, 2] \times ([0, 1] \setminus [\frac12, 3]) = [0, 2] \times [0, \frac12)$: из прямоугольника $[0, 2] \times [0, 1]$ вырезана верхняя половина вместе с отрезком на высоте $\frac12$.

*Ответ:* (б) $[0, 2] \times [0, \frac12)$, прямоугольник без верхней стороны.
:::

::: {.problem #prob:lec15:union-union}
Докажи, что $\bigcup\bigcup (A \times B) \subseteq A \cup B$ для любых $A$, $B$. Когда включение обращается в равенство?
:::

::: solution
*Ключ:* спускаться по уровням вложенности, как в замечании [-@rem:lec14:union-level]. Элементы $A \times B$ — пары $(a, b) = \{\{a\}, \{a, b\}\}$ с $a \in A$, $b \in B$, поэтому элементы $\bigcup (A \times B)$ — множества $\{a\}$ и $\{a, b\}$ для таких $a$, $b$, а элементы $\bigcup\bigcup (A \times B)$ — элементы этих множеств, то есть $a$ или $b$. Значит, каждый элемент $\bigcup\bigcup(A \times B)$ лежит в $A$ или в $B$.

Если $A \ne \varnothing$ и $B \ne \varnothing$, верно и обратное: для $a \in A$ возьмем любое $b \in B$; тогда $a \in \{a\} \in (a, b) \in A \times B$, и $a \in \bigcup\bigcup (A \times B)$; так же для $b \in B$ с любым $a \in A$.

Если оба пусты, обе части равны $\varnothing$.

Если пусто ровно одно из них, то $A \times B = \varnothing$ и $\bigcup\bigcup \varnothing = \varnothing$, а $A \cup B \ne \varnothing$: например, $\bigcup\bigcup(\{1\} \times \varnothing) = \varnothing \ne \{1\}$.

*Ответ:* Равенство выполнено тогда и только тогда, когда $A$ и $B$ либо оба пусты, либо оба непусты.
:::

# Итоги

- Пара $(a, b) = \{\{a\}, \{a, b\}\}$ помнит порядок: $(a, b) = (c, d) \iff a = c \wedge b = d$; компоненты восстанавливаются как элемент $\bigcap (a, b)$ и элементы $\bigcup (a, b)$.
- Пара — обычное множество, поэтому к парам применимы аксиома основания и операции над множествами: уравнения на пары сводятся к равенствам компонент, а «петли» по $\in$ невозможны.
- Декартово произведение не коммутативно и не ассоциативно, $A \times \varnothing = \varnothing$, а сокращать $A \times C \subseteq B \times C$ на $C$ можно только при $C \ne \varnothing$.
- Объединение по одному множителю раскрывается: $(A \cup B) \times C = (A \times C) \cup (B \times C)$; для двух множителей сразу такое равенство неверно.
- Пересечения берутся покомпонентно: $(A \times B) \cap (C \times D) = (A \cap C) \times (B \cap D)$. Разность при общем множителе: $(A \times C) \setminus (B \times C) = (A \setminus B) \times C$.
- Скобки в кортежах и в $A_1 \times \ldots \times A_n$ ставятся слева: $(a, b, c) = ((a, b), c)$, $\R^3 = \R^2 \times \R$, и произведение плоской фигуры на отрезок — фигура в пространстве: круг дает сплошной цилиндр, а окружность — его боковую поверхность.
- При $n \ge 2$ степень $A^n$ состоит из кортежей длины $n$. Два кортежа одной длины $n$ равны тогда и только тогда, когда равны их соответствующие компоненты. По определению $A^1 = A$ и $A^0 = \{\varnothing\}$.
