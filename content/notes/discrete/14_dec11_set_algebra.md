---
course: discrete
lecture: 14
date: 2026-12-11
title: Парадокс Рассела. Булеан и объединение. Алгебра множеств
topic: sets
synced: [lecture]
---

# Контекст

В лекции 13 множества получались двумя способами: перечислением элементов и выделением подмножества из уже имеющегося множества (аксиома [-@ax:lec13:specification]). Остались два вопроса: зачем при выделении объемлющее множество и как получить множество, которое не лежит внутри данного. На первый отвечает парадокс Рассела, на второй — множество подмножеств $\mathcal{P}(A)$ и объединение семейства $\bigcup A$. Из объединения и выделения получаются привычные $\cup$, $\cap$, $\setminus$ и дополнение, а их свойства, тождества алгебры множеств, оказываются законами логики из лекции 1, переписанными на язык принадлежности. Мы научимся доказывать такие тождества тремя способами (поэлементно, таблицей принадлежности, цепочкой известных тождеств) и опровергать неверные контрпримером. Множество подмножеств сразу понадобится в лекции 15: из него выделяется декартово произведение.

# После прочтения ты сможешь

- доказывать, что множества с заданным свойством не существует: через запрет бесконечных убывающих цепочек по $\in$ или приемом из парадокса Рассела;
- выписывать множество подмножеств $\mathcal{P}(A)$ конечного множества, выделять из $\mathcal{P}(A)$ множества с заданным свойством и доказывать включения между множествами подмножеств;
- вычислять объединение семейства $\bigcup A$, в том числе повторное $\bigcup\bigcup A$ и объединение бесконечного семейства отрезков;
- переводить операции $\cup$, $\cap$, $\setminus$ и дополнение в логические связки и доказывать включения через произвольный элемент;
- доказывать тождества алгебры множеств поэлементно, таблицей принадлежности и цепочкой известных тождеств, а неверные тождества опровергать контрпримером;
- переходить между формами включения $A \subseteq B$, $A \cap B = A$, $A \cup B = B$, $A \setminus B = \varnothing$ и доказывать включения, не разбирая элементов;
- проверять, возможна ли заданная принадлежность, сочетая операции над множествами с аксиомой основания.

# Теория

## Парадокс Рассела {#sec:lec14:russell}

Аксиома выделения собирает элементы со свойством $\varphi$ только внутри *заданного* множества $A$. Исторически множество понимали шире: любое свойство $\varphi$ задает множество *всех* объектов, которые им обладают. Возьмем в качестве свойства $x \notin x$, и такое понимание приведет к противоречию.

::: {.lemma #lem:lec14:russell title="парадокс Рассела"}
Не существует множества $R$ такого, что $\forall x\, (x \in R \iff x \notin x)$.
:::

::: proof
*Идея:* подставим в условие на $R$ само $R$.

Пусть такое $R$ существует. Подставив $x := R$, получаем $R \in R \iff R \notin R$. Если $R \notin R$, то по этой равносильности $R \in R$ — противоречие; значит, $R \in R$. Но тогда по той же равносильности $R \notin R$ — снова противоречие. Итак, предположение о существовании $R$ ведет к противоречию, и такого $R$ нет.
:::

Так что множества $\{x \mid x \notin x\}$ не существует, хотя условие $x \notin x$ выглядит безобидно (бытовой вариант — брадобрей, который бреет ровно тех, кто не бреется сам: такого брадобрея не бывает).

::: {.corollary #cor:lec14:no-universal title="нет множества всех множеств"}
1. Для любого множества $A$ множество $R_A = \{x \in A \mid x \notin x\}$ не является элементом $A$.
2. Не существует множества $V$, содержащего все множества: $\forall x\, (x \in V)$.
:::

::: proof
*Пункт 1.* Пусть $R_A \in A$. По аксиоме выделения $R_A \in R_A \iff R_A \in A \wedge R_A \notin R_A \iff R_A \notin R_A$ — то же противоречие, что в лемме [-@lem:lec14:russell].

*Пункт 2.* Если бы $V$ существовало, то по пункту 1 $R_V \notin V$, а это противоречит $\forall x\, (x \in V)$.
:::

Аксиома [-@ax:lec13:foundation] здесь не нужна (с ней пункт 2 проще: все множества удовлетворяют $x \notin x$, и $V$ совпало бы с запрещенным $R$). Выделение «изнутри» заданного множества безопасно, потому что $R_A$ всегда оказывается вне $A$; поэтому в аксиоме [-@ax:lec13:specification] обязательно стоит «$x \in A$».

::: {.remark #rem:lec14:nonexistence title="как доказывать, что множества нет"}
Задачи вида «докажи, что не существует множества $S$, такого что …» решаются от противного одним из двух приемов.

1. *Цепочка.* Из свойства $S$ вывести, что $S \in S$, или $a \in b \in a$, или другую бесконечную цепочку $\ni$, — противоречие с аксиомой [-@ax:lec13:foundation].
2. *Прием Рассела.* Выделить $R_S = \{x \in S \mid x \notin x\}$. По следствию [-@cor:lec14:no-universal] $R_S \notin S$; остается проверить, что свойство $S$ требует $R_S \in S$.

Первый прием короче, второй работает и там, где аксиома основания запрещена условием задачи. Оба применены к одному множеству в задаче [-@prob:lec14:nonempty].
:::

## Множество подмножеств {#sec:lec14:powerset}

Парадокс Рассела показывает, что существование каждого нового множества нужно обеспечить правилом. Перечисление и выделение у нас есть, но первое дает только конечные множества, а второе — только части данного. Например, множество, элементами которого служат все части $\N$, так не построить. Для него нужна отдельная аксиома.

::: {.axiom #ax:lec14:powerset title="множество всех подмножеств (булеан)"}
Для любого множества $A$ существует множество $\mathcal{P}(A)$ такое, что для каждого $x$
$$x \in \mathcal{P}(A) \iff x \subseteq A.$$
:::

$\mathcal{P}(A)$ — множество всех подмножеств $A$ (power set), его называют также *множеством-степенью* или *булеаном* множества $A$. По лемме [-@lem:lec13:empty] $\varnothing \subseteq A$, а по лемме [-@lem:lec13:subset] $A \subseteq A$, поэтому всегда $\varnothing \in \mathcal{P}(A)$ и $A \in \mathcal{P}(A)$.

::: {.example #ex:lec14:powerset}
Найдем множества подмножеств:

- (а) $\mathcal{P}(\varnothing) = \{\varnothing\}$;
- (б) $\mathcal{P}(\{1, 2\}) = \{\varnothing, \{1\}, \{2\}, \{1, 2\}\}$.

*Решение.* (а) Так как $\varnothing \subseteq \varnothing$, имеем $\varnothing \in \mathcal{P}(\varnothing)$. Других элементов нет: если $y \in \mathcal{P}(\varnothing)$, то $y \subseteq \varnothing$, то есть $\forall x\, (x \in y \to x \in \varnothing)$. Заключение импликации ложно при любом $x$, поэтому ложна и посылка: $x \notin y$ для всех $x$. Значит, $y$ пусто и $y = \varnothing$ (следствие [-@cor:lec13:empty-unique]).

(б) Пусть $y \in \mathcal{P}(\{1, 2\})$, то есть $\forall x\, (x \in y \to x = 1 \vee x = 2)$. Кроме $1$ и $2$, в $y$ ничего быть не может, и $y$ определяется ответами на два вопроса: верно ли $1 \in y$ и верно ли $2 \in y$ (рис. [-@fig:lec14:powerset]):

- если $1 \in y$ и $2 \in y$, то $y = \{1, 2\}$;
- если $1 \in y$ и $2 \notin y$, то $y = \{1\}$;
- если $1 \notin y$ и $2 \in y$, то $y = \{2\}$;
- если $1 \notin y$ и $2 \notin y$, то $y = \varnothing$.

Все четыре множества — подмножества $\{1, 2\}$.
:::

У $\{1, 2\}$ два элемента, а у $\mathcal{P}(\{1, 2\})$ их $4 = 2^2$; у $\varnothing$ ноль элементов, а у $\mathcal{P}(\varnothing)$ один: $1 = 2^0$.

Это не совпадение: у множества из $n$ элементов ровно $2^n$ подмножеств — каждое из $n$ решений «брать или не брать» удваивает число вариантов. Строго это докажем в лекции о подсчете.

```{.tikz #fig:lec14:powerset caption="Подмножества $y \subseteq \\{1, 2\\}$: на каждом уровне решаем, входит ли очередной элемент в $y$; четыре листа — четыре элемента $\mathcal{P}(\\{1, 2\\})$"}
\begin{tikzpicture}[level distance=1.1cm, level 1/.style={sibling distance=4.2cm}, level 2/.style={sibling distance=2.1cm}, every node/.style={font=\small}, edge from parent/.style={draw, thick}, lf/.style={draw, rounded corners, fill=nbblue!12, minimum width=1.3cm}]
  \node {$y \subseteq \{1, 2\}$}
    child { node {$1 \in y$}
      child { node[lf] {$\{1, 2\}$} edge from parent node[left, nbgreen] {$2 \in y$} }
      child { node[lf] {$\{1\}$} edge from parent node[right, nbred] {$2 \notin y$} } }
    child { node {$1 \notin y$}
      child { node[lf] {$\{2\}$} edge from parent node[left, nbgreen] {$2 \in y$} }
      child { node[lf] {$\varnothing$} edge from parent node[right, nbred] {$2 \notin y$} } };
\end{tikzpicture}
```

::: {.remark #rem:lec14:powerset-corner tag="корнер-кейс"}
$\mathcal{P}(\varnothing) = \{\varnothing\} \ne \varnothing$: у пустого множества есть ровно одно подмножество — оно само. Дальше:
$$\mathcal{P}(\mathcal{P}(\varnothing)) = \mathcal{P}(\{\varnothing\}) = \{\varnothing, \{\varnothing\}\}.$$

И еще одна частая путаница: $A \in \mathcal{P}(A)$ всегда, а $A \subseteq \mathcal{P}(A)$, вообще говоря, нет. Пусть $A = \{\{\varnothing\}\}$; тогда $\mathcal{P}(A) = \{\varnothing, \{\{\varnothing\}\}\}$, и единственный элемент $\{\varnothing\}$ множества $A$ не лежит в $\mathcal{P}(A)$: он не пуст и не равен $\{\{\varnothing\}\}$, так как $\varnothing \ne \{\varnothing\}$.
:::

::: {.example #ex:lec14:p-inj}
$\mathcal{P}(X) = \mathcal{P}(Y)$ тогда и только тогда, когда $X = Y$.

*Решение.* Пусть $\mathcal{P}(X) = \mathcal{P}(Y)$. Так как $X \subseteq X$, имеем $X \in \mathcal{P}(X) = \mathcal{P}(Y)$, то есть $X \subseteq Y$. Аналогично $Y \subseteq X$, и по лемме [-@lem:lec13:subset] $X = Y$.

Обратно, если $X = Y$, то $\mathcal{P}(X) = \mathcal{P}(Y)$ по принципу замены (следствие [-@cor:lec13:substitution]): для любого $a$ имеем $a \subseteq X \iff a \subseteq Y$.
:::

## Объединение семейства {#sec:lec14:union}

Перечисление, выделение и множество подмножеств не позволяют «склеить» несколько множеств в одно. Попробуем построить множество, элементы которого — все натуральные числа и еще само $\N$. Перечислением его не получить (оно бесконечно), выделением тоже: сначала понадобилось бы множество, где уже лежат и все числа, и само $\N$, а из принятых нами аксиом и свойств чисел мы такого пока не получили.

Еще пример: все отрезки длины $1$ на прямой собраны в множество $S \subseteq \mathcal{P}(\R)$ (пример [-@ex:lec14:segments] ниже), и хочется говорить о множестве точек, покрытых хотя бы одним из них. Обе задачи решает последняя аксиома: элементы множества $A$ можно «высыпать» в одно множество.

::: {.axiom #ax:lec14:union title="объединение"}
Для любого множества $A$ существует множество $\bigcup A$ такое, что для каждого $x$
$$x \in \bigcup A \iff \exists \alpha\, (x \in \alpha \wedge \alpha \in A).$$
:::

$\bigcup A$ — множество элементов элементов $A$: элементы множества $A$ мыслятся как «мешки», и $\bigcup A$ — это содержимое всех мешков, высыпанное в один.

::: {.example #ex:lec14:union}
- (а) $\bigcup \varnothing = \varnothing$: если $x \in \bigcup \varnothing$, то $x \in \alpha \in \varnothing$ для некоторого $\alpha$, но $\alpha \in \varnothing$ невозможно. Значит, $\bigcup \varnothing$ пусто и по следствию [-@cor:lec13:empty-unique] равно $\varnothing$.
- (б) $\bigcup \{A\} = A$: $x \in \bigcup\{A\} \iff \exists \alpha\, (x \in \alpha \wedge \alpha = A) \iff x \in A$ (в последнем переходе свидетель $\alpha = A$).
- (в) Для $A = \{\{1, 2, 3\}, \{1\}, \{2, 4\}\}$ получаем $\bigcup A = \{1, 2, 3, 4\}$. Условие $\alpha \in A$ — дизъюнкция $\alpha = \{1, 2, 3\} \vee \alpha = \{1\} \vee \alpha = \{2, 4\}$. Распределяем условие $x \in \alpha$ по членам дизъюнкции (дистрибутивность, см. доказательство теоремы [-@thm:lec14:identities]) и переставляем $\exists$ с $\vee$ (замечание [-@rem:lec02:distribute]):
  $$x \in \bigcup A \iff x \in \{1, 2, 3\} \vee x \in \{1\} \vee x \in \{2, 4\} \iff x = 1 \vee x = 2 \vee x = 3 \vee x = 4.$$
:::

::: {.example #ex:lec14:segments}
Пусть $S$ — множество всех отрезков длины $1$ на прямой: $S = \{X \in \mathcal{P}(\R) \mid \exists a \in \R\ X = [a, a + 1]\}$, короче $S = \{[a, a + 1] \mid a \in \R\}$ (напомним, $[a, b] = \{x \in \R \mid a \le x \le b\}$). Покажем, что $\bigcup S = \R$.

*Решение.* Если $x \in \bigcup S$, то $x \in X \in S$ для некоторого $X$, то есть $x \in [a, a + 1]$ для некоторого $a$, и по определению отрезка $x \in \R$.

Обратно, пусть $x \in \R$. Отрезок $[x, x + 1] \in S$ содержит $x$, поэтому $x \in \bigcup S$ (рис. [-@fig:lec14:segments]).

Такой отрезок не единственный: подходят и $[x - \frac12, x + \frac12]$, и бесконечно много других. Итак, объединение множества отрезков, каждый из которых ограничен, — вся прямая.
:::

```{.tikz #fig:lec14:segments caption="Несколько элементов семейства $S = \\{[a, a + 1] \mid a \in \R\\}$; каждая точка $x$ прямой покрыта, например, отрезками $[x, x + 1]$ и $[x - \frac12, x + \frac12]$, поэтому $\bigcup S = \R$"}
\begin{tikzpicture}[x=1.4cm, seg/.style={very thick, nbblue, {Bracket[]}-{Bracket[]}}]
  \draw[-{Stealth}] (-3.3,0) -- (4.3,0) node[right] {$\R$};
  \foreach \t in {-3,-2,-1,0,1,2,3,4} { \draw (\t,0.07) -- (\t,-0.07) node[below] {\small $\t$}; }
  \draw[seg] (-2.6,0.5) -- (-1.6,0.5);
  \draw[seg] (-1.2,0.9) -- (-0.2,0.9);
  \draw[seg] (0.3,0.5) -- (1.3,0.5);
  \draw[seg] (2.1,0.9) -- (3.1,0.9);
  \fill[nbred] (1.7,0) circle (2pt) node[below=3pt] {$x$};
  \draw[seg, nbred] (1.7,1.5) -- (2.7,1.5) node[right, font=\small] {$[x, x + 1]$};
  \draw[seg, nborange] (1.2,2.15) -- (2.2,2.15) node[right, font=\small] {$[x - \frac12, x + \frac12]$};
  \draw[aux] (1.7,0) -- (1.7,2.15);
\end{tikzpicture}
```

::: {.example #ex:lec14:union-mono}
Если $X \subseteq Y$, то $\bigcup X \subseteq \bigcup Y$.

*Решение.* Возьмем произвольное $a \in \bigcup X$: $a \in \alpha$ для некоторого $\alpha \in X$. Так как $X \subseteq Y$, то $\alpha \in Y$, и $\alpha$ — свидетель того, что $a \in \bigcup Y$.
:::

Вернемся к первому вопросу раздела. Множество $\{\N, \{\N\}\}$ существует по аксиоме перечисления, и $\bigcup\{\N, \{\N\}\}$ состоит ровно из натуральных чисел и самого $\N$: $x$ лежит в нём тогда и только тогда, когда $x \in \N$ или $x = \N$ — единственный элемент $\{\N\}$ (это рассуждение — пункт (в) примера [-@ex:lec14:union] в общем виде, см. формулы после определения [-@def:lec14:operations]).

::: {.remark #rem:lec14:union-level tag="подводный камень"}
$\bigcup$ спускается ровно на один уровень вложенности: элементы $\bigcup A$ — это элементы элементов $A$, а не элементы $A$. Поэтому $\bigcup A$, вообще говоря, не подмножество $A$ и не надмножество. Пусть $A = \{\{1\}\}$, тогда $\bigcup A = \{1\}$. Здесь $1 \in \bigcup A$, но $1 \notin A$ (иначе $1 = \{1\}$, что невозможно по замечанию [-@rem:lec13:singleton]), так что $\bigcup A \not\subseteq A$; и $\{1\} \in A$, но $\{1\} \notin \bigcup A$ (по той же причине), так что $A \not\subseteq \bigcup A$.

И не путать $\{A, B\}$ с $\bigcup\{A, B\}$: в $\{\{1\}, \{2\}\}$ два элемента — множества $\{1\}$ и $\{2\}$, а $\bigcup\{\{1\}, \{2\}\} = \{1, 2\}$ — два числа.

Повторное объединение спускается на два уровня:
$$\bigcup\bigcup\{\{\{1\}, \{2, 3\}\}, \{\{4\}\}\} = \bigcup\{\{1\}, \{2, 3\}, \{4\}\} = \{1, 2, 3, 4\}.$$
:::

::: {.example #ex:lec14:half-open}
Пусть $\N_+ = \{n \in \N \mid n > 0\}$ и $T = \{[0, 1 - \frac1n] \mid n \in \N_+\}$ — семейство отрезков $[0, 0], [0, \frac12], [0, \frac23], \dots$ Тогда $\bigcup T = [0, 1) = \{x \in \R \mid 0 \le x < 1\}$.

*Решение.* «$\subseteq$»: если $x \in [0, 1 - \frac1n]$, то $0 \le x \le 1 - \frac1n < 1$. «$\supseteq$»: пусть $0 \le x < 1$. Тогда $1 - x > 0$, и найдется $n \in \N_+$ с $n \ge \frac{1}{1 - x}$; для него $\frac1n \le 1 - x$, то есть $x \le 1 - \frac1n$ и $x \in [0, 1 - \frac1n] \in T$.

Каждый отрезок семейства содержит свой правый конец, а объединение точку $1$ не содержит: она не лежит ни в одном отрезке. Объединение бесконечного семейства может оказаться «не того вида», что его члены: отрезки дали полуинтервал, отрезки длины $1$ в примере [-@ex:lec14:segments] — всю прямую.
:::

::: {.remark #rem:lec14:indexed title="индексная запись и пересечение семейства"}
Если множества занумерованы, $A_i$ при $i \in I$, и все они — подмножества одного $U$, то семейство $\{A_i \mid i \in I\} = \{X \in \mathcal{P}(U) \mid \exists i \in I\ X = A_i\}$ существует по аксиоме выделения, и пишут $\bigcup_{i \in I} A_i := \bigcup \{A_i \mid i \in I\}$: $x \in \bigcup_{i \in I} A_i \iff \exists i \in I\ (x \in A_i)$. Так, $\bigcup T$ из примера [-@ex:lec14:half-open] — это $\bigcup_{n \in \N_+} [0, 1 - \frac1n]$.

Для пересечения отдельной аксиомы не нужно. Если $A \ne \varnothing$, возьмем любое $\alpha_0 \in A$ и положим $\bigcap A := \{x \in \alpha_0 \mid \forall \alpha \in A\ (x \in \alpha)\}$ — элементы, лежащие во *всех* членах семейства. Результат одинаков при любом выборе $\alpha_0$: такой $x$ лежит в каждом члене. Пример: $\bigcap_{n \in \N_+} [-\frac1n, \frac1n] = \{0\}$.

В курсе пересечение берут по непустому семейству: условие $\forall \alpha \in \varnothing\ (x \in \alpha)$ истинно для любого $x$, а множества всех множеств нет (следствие [-@cor:lec14:no-universal]). Если заранее ограничить $x$ универсумом $U$, можно отдельно принять соглашение $\bigcap \varnothing = U$.
:::

## Алгебра множеств {#sec:lec14:algebra}

Объединение двух множеств — частный случай объединения семейства: берем семейство $\{A, B\}$ (при $A = B$ в нём один член). Пересечение и разность получаются выделением из $A$.

::: {.definition #def:lec14:operations title="объединение, пересечение, разность"}
Для множеств $A$ и $B$:

- *объединение* $A \cup B := \bigcup \{A, B\}$;
- *пересечение* $A \cap B := \{x \in A \mid x \in B\}$;
- *разность* $A \setminus B := \{x \in A \mid x \notin B\}$.

Множества $A$ и $B$ *пересекаются*, если $A \cap B \ne \varnothing$, то есть $\exists x\, (x \in A \wedge x \in B)$; иначе $A$ и $B$ *не пересекаются* (disjoint).
:::

Из определений: для каждого $x$
$$x \in A \cup B \iff x \in A \vee x \in B, \quad x \in A \cap B \iff x \in A \wedge x \in B, \quad x \in A \setminus B \iff x \in A \wedge x \notin B.$$
Два последних — прямо аксиома выделения, первое получается так же, как в примере [-@ex:lec14:union] (пункт (в)):
$$x \in \bigcup\{A, B\} \iff \exists \alpha\, (x \in \alpha \wedge (\alpha = A \vee \alpha = B)) \iff x \in A \vee x \in B.$$

Операции над множествами — это связки над утверждениями о принадлежности: $\cup$ — это $\vee$, $\cap$ — это $\wedge$, $\setminus$ — это «и не».

::: {.lemma #lem:lec14:basic-incl title="простейшие включения"}
Для любых $A$, $B$:

- $A \cap B \subseteq A \subseteq A \cup B$;
- $A \cap B \subseteq B \subseteq A \cup B$;
- $A \setminus B \subseteq A$ и $(A \setminus B) \cap B = \varnothing$.
:::

::: proof
Каждое включение — тавтология о принадлежности: например, $x \in A \wedge x \in B \to x \in A$ и $x \in A \to x \in A \vee x \in B$ истинны при любых значениях. Последнее: если $x \in (A \setminus B) \cap B$, то $x \notin B$ и $x \in B$ — противоречие, значит, элементов нет.
:::

::: {.lemma #lem:lec14:subset-equiv title="три формы включения"}
Для любых множеств $A$ и $B$ равносильны условия:

1. $A \subseteq B$;
2. $A \cap B = A$;
3. $A \cup B = B$.
:::

Пример: $\{1\} \subseteq \{1, 2\}$, и действительно $\{1\} \cap \{1, 2\} = \{1\}$, $\{1\} \cup \{1, 2\} = \{1, 2\}$.

::: proof
*Идея:* доказываем по кругу (1) $\Rightarrow$ (2) $\Rightarrow$ (3) $\Rightarrow$ (1) — три импликации вместо шести.

$(1) \Rightarrow (2)$. По лемме [-@lem:lec14:basic-incl] $A \cap B \subseteq A$. Обратно, если $x \in A$, то $x \in B$ (так как $A \subseteq B$), значит, $x \in A \cap B$. По лемме [-@lem:lec13:subset] $A \cap B = A$.

$(2) \Rightarrow (3)$. По лемме [-@lem:lec14:basic-incl] $B \subseteq A \cup B$. Обратно, пусть $x \in A \cup B$, то есть $x \in A$ или $x \in B$. Если $x \in A$, то из $A = A \cap B$ получаем $x \in A \cap B$, откуда $x \in B$. Если $x \in B$, доказывать нечего.

$(3) \Rightarrow (1)$. По лемме [-@lem:lec14:basic-incl] $A \subseteq A \cup B$, а $A \cup B = B$.
:::

Часто все рассматриваемые множества — подмножества одного фиксированного множества $U$. Его называют *универсальным множеством* или *универсумом* (universe) — для данной задачи; например, в задачах о множествах чисел $U = \R$.

::: {.definition #def:lec14:complement title="дополнение"}
Если универсум $U$ задан (или ясен из контекста), то для $A \subseteq U$ *дополнение* $A$ (до $U$) — это $\bar A := U \setminus A$.
:::

::: {.lemma #lem:lec14:diff-complement title="разность через дополнение"}
Для любого $U$ и любых $A, B \subseteq U$: $A \setminus B = A \cap \bar B$.
:::

::: proof
Для каждого $x$
$$\begin{aligned}
x \in A \setminus B &\iff x \in A \wedge \neg(x \in B)\\
&\iff x \in A \wedge \bigl(x \in U \wedge \neg(x \in B)\bigr)\\
&\iff x \in A \wedge x \in \bar B \iff x \in A \cap \bar B.
\end{aligned}$$
Во второй равносильности условие $x \in U$ добавлено потому, что оно следует из $x \in A$: $A \subseteq U$.
:::

Пример: при $U = \{1, 2, 3\}$, $A = \{1, 2\}$, $B = \{2, 3\}$ имеем $\bar B = \{1\}$ и $A \cap \bar B = \{1\} = A \setminus B$. Лемма заменяет разность пересечением, а для пересечений, объединений и дополнений ниже есть полный набор тождеств.

Дополнение зависит от универсума: дополнение множества четных натуральных чисел до $\N$ — нечетные натуральные, а до $\Z$ — нечетные целые вместе с отрицательными четными. Поэтому без универсума запись $\bar A$ смысла не имеет.

Наглядно операции изображают *диаграммами Эйлера* (рис. [-@fig:lec14:euler]): множества — фигуры на плоскости, элементы — точки. Диаграммы полезны, чтобы угадать ответ или найти контрпример, но никакая диаграмма ничего не доказывает.

```{.tikz #fig:lec14:euler caption="Диаграммы Эйлера для операций над множествами $A, B \subseteq U$; закрашен результат операции"}
\begin{tikzpicture}[set/.style={draw, thick}, sh/.style={fill=nbblue!35}]
  \def\A{(-0.38,0) circle (0.62)}
  \def\B{(0.38,0) circle (0.62)}
  \begin{scope}
    \fill[sh] \A; \fill[sh] \B;
    \draw[set] \A; \draw[set] \B; \draw (-1.4,-0.85) rectangle (1.4,0.85);
    \node at (-0.98,0.66) {\small $A$}; \node at (0.98,0.66) {\small $B$}; \node at (-1.22,-0.66) {\small $U$};
    \node at (0,-1.15) {$A \cup B$};
  \end{scope}
  \begin{scope}[xshift=3.15cm]
    \begin{scope} \clip \A; \fill[sh] \B; \end{scope}
    \draw[set] \A; \draw[set] \B; \draw (-1.4,-0.85) rectangle (1.4,0.85);
    \node at (-0.98,0.66) {\small $A$}; \node at (0.98,0.66) {\small $B$}; \node at (-1.22,-0.66) {\small $U$};
    \node at (0,-1.15) {$A \cap B$};
  \end{scope}
  \begin{scope}[xshift=6.3cm]
    \fill[sh] \A; \fill[white] \B;
    \draw[set] \A; \draw[set] \B; \draw (-1.4,-0.85) rectangle (1.4,0.85);
    \node at (-0.98,0.66) {\small $A$}; \node at (0.98,0.66) {\small $B$}; \node at (-1.22,-0.66) {\small $U$};
    \node at (0,-1.15) {$A \setminus B = A \cap \bar B$};
  \end{scope}
  \begin{scope}[xshift=9.45cm]
    \fill[sh] (-1.4,-0.85) rectangle (1.4,0.85);
    \fill[white] (0,0) circle (0.62);
    \draw[set] (0,0) circle (0.62); \draw (-1.4,-0.85) rectangle (1.4,0.85);
    \node at (0,0) {\small $A$}; \node at (-1.22,-0.66) {\small $U$};
    \node at (0,-1.15) {$\bar A = U \setminus A$};
  \end{scope}
\end{tikzpicture}
```

::: {.theorem #thm:lec14:identities title="тождества алгебры множеств"}
Для любого множества $U$ и любых $A, B, C \subseteq U$:

1. $A \cap A = A$, $A \cup A = A$ (идемпотентность);
2. $A \cap B = B \cap A$, $A \cup B = B \cup A$ (коммутативность);
3. $(A \cap B) \cap C = A \cap (B \cap C)$, $(A \cup B) \cup C = A \cup (B \cup C)$ (ассоциативность);
4. $A \cap (A \cup B) = A$, $A \cup (A \cap B) = A$ (поглощение);
5. $A \cap (B \cup C) = (A \cap B) \cup (A \cap C)$, $A \cup (B \cap C) = (A \cup B) \cap (A \cup C)$ (дистрибутивность);
6. $\bar{\bar A} = A$ (двойное дополнение);
7. $\overline{A \cap B} = \bar A \cup \bar B$, $\overline{A \cup B} = \bar A \cap \bar B$ (законы де Моргана);
8. $A \cap \varnothing = \varnothing$, $A \cup \varnothing = A$, $A \cap U = A$, $A \cup U = U$, $\bar\varnothing = U$, $\bar U = \varnothing$;
9. $A \cap \bar A = \varnothing$, $A \cup \bar A = U$.
:::

Проверим на примере: $U = \{1, 2, 3, 4\}$, $A = \{1, 2\}$, $B = \{2, 3\}$. Тогда $\overline{A \cap B} = \overline{\{2\}} = \{1, 3, 4\}$ и $\bar A \cup \bar B = \{3, 4\} \cup \{1, 4\} = \{1, 3, 4\}$ — первый закон де Моргана.

::: proof
*Идея:* каждое тождество — это логическая эквивалентность, переписанная на язык принадлежности.

Обе части каждого тождества — подмножества $U$, поэтому достаточно сравнить их на элементах $x \in U$. Для такого $x$ обозначим через $\alpha$, $\beta$, $\gamma$ высказывания «$x \in A$», «$x \in B$», «$x \in C$». По формулам после определения [-@def:lec14:operations] высказывание $x \in A \cap B$ равносильно $\alpha \wedge \beta$, $x \in A \cup B$ — $\alpha \vee \beta$, $x \in \bar A$ — $\neg\alpha$; высказывание $x \in \varnothing$ ложно, $x \in U$ истинно. Поэтому тождество верно, если формулы, соответствующие его частям, логически эквивалентны.

*Пункт 5.* Для второй дистрибутивности
$$\begin{aligned}
x \in A \cup (B \cap C) &\iff \alpha \vee (\beta \wedge \gamma),\\
x \in (A \cup B) \cap (A \cup C) &\iff (\alpha \vee \beta) \wedge (\alpha \vee \gamma).
\end{aligned}$$
Эквивалентность $\alpha \vee (\beta \wedge \gamma) \equiv (\alpha \vee \beta) \wedge (\alpha \vee \gamma)$ проверяем таблицей истинности:

| $\alpha\beta\gamma$ | $\beta \wedge \gamma$ | $\alpha \vee (\beta \wedge \gamma)$ | $\alpha \vee \beta$ | $\alpha \vee \gamma$ | $(\alpha \vee \beta) \wedge (\alpha \vee \gamma)$ |
|:---:|:---:|:-----:|:---:|:---:|:--------:|
| $000$ | $0$ | $0$ | $0$ | $0$ | $0$ |
| $001$ | $0$ | $0$ | $0$ | $1$ | $0$ |
| $010$ | $0$ | $0$ | $1$ | $0$ | $0$ |
| $011$ | $1$ | $1$ | $1$ | $1$ | $1$ |
| $100$ | $0$ | $1$ | $1$ | $1$ | $1$ |
| $101$ | $0$ | $1$ | $1$ | $1$ | $1$ |
| $110$ | $0$ | $1$ | $1$ | $1$ | $1$ |
| $111$ | $1$ | $1$ | $1$ | $1$ | $1$ |

Третий и последний столбцы совпадают во всех восьми строках. Первая дистрибутивность проверяется такой же таблицей для $\alpha \wedge (\beta \vee \gamma)$ и $(\alpha \wedge \beta) \vee (\alpha \wedge \gamma)$: при $\alpha = 0$ обе формулы ложны, при $\alpha = 1$ обе совпадают с $\beta \vee \gamma$.

*Пункты 1 и 4.* Нужны эквивалентности $\alpha \wedge \alpha \equiv \alpha \vee \alpha \equiv \alpha$ и $\alpha \wedge (\alpha \vee \beta) \equiv \alpha \vee (\alpha \wedge \beta) \equiv \alpha$. При $\alpha = 0$ все эти формулы ложны, при $\alpha = 1$ все истинны.

*Пункты 2, 3, 6, 7* — это коммутативность, ассоциативность, снятие двойного отрицания и законы де Моргана для связок (утверждение [-@prop:lec01:laws]). Например, при $x \in U$
$$x \in \overline{A \cap B} \iff \neg(\alpha \wedge \beta) \iff \neg\alpha \vee \neg\beta \iff x \in \bar A \cup \bar B.$$

*Пункты 8 и 9* следуют из того, что конъюнкция с ложным высказыванием ложна, а с истинным равносильна второму члену, дизъюнкция с истинным истинна, а с ложным равносильна второму члену, $\alpha \wedge \neg\alpha$ всегда ложно, а $\alpha \vee \neg\alpha$ всегда истинно.
:::

::: {.remark #rem:lec14:parens}
Из ассоциативности следует, что в выражениях $A_1 \cap A_2 \cap \ldots \cap A_n$ и $A_1 \cup \ldots \cup A_n$ скобки можно опускать: при любой расстановке получается одно и то же множество. Для разности это неверно: $A \setminus (B \setminus C)$ и $(A \setminus B) \setminus C$, вообще говоря, различны (задача [-@prob:lec14:identities]).
:::

### Метод: таблица принадлежности

Доказательство теоремы [-@thm:lec14:identities] дает и общий способ проверять любое тождество, составленное из $\cup$, $\cap$, $\setminus$ и дополнения: элемент $x \in U$ может лежать или не лежать в каждом из множеств $A$, $B$, $C$ — всего $2^3 = 8$ вариантов. На диаграмме Эйлера трех множеств это восемь областей (рис. [-@fig:lec14:regions], слева).

Тождество верно тогда и только тогда, когда обе части дают одинаковый результат во всех восьми строках таблицы — это та же таблица истинности из лекции 1. Строка, в которой части различаются, сразу дает контрпример: достаточно положить $U = \{x\}$ и включить $x$ в те множества, где в строке стоит $1$.

::: {.example #ex:lec14:identity}
Докажи, что $A \setminus (B \setminus C) = (A \setminus B) \cup (A \cap C)$, двумя способами: цепочкой тождеств и таблицей принадлежности.

*Решение цепочкой.* В качестве универсума возьмем $U = A \cup B \cup C$ (при доказательстве тождеств дополнение часто используют без пояснений, подразумевая такой универсум). По лемме [-@lem:lec14:diff-complement] и теореме [-@thm:lec14:identities]:
$$\begin{aligned}
A \setminus (B \setminus C) &= A \cap \overline{B \cap \bar C} = A \cap (\bar B \cup \bar{\bar C}) = A \cap (\bar B \cup C)\\
&= (A \cap \bar B) \cup (A \cap C) = (A \setminus B) \cup (A \cap C).
\end{aligned}$$
Шаги: закон де Моргана, двойное дополнение, дистрибутивность, снова $A \cap \bar B = A \setminus B$.

*Решение таблицей.* Столбцы $\alpha$, $\beta$, $\gamma$ — принадлежность $x$ множествам $A$, $B$, $C$:

| $\alpha\beta\gamma$ | $B \setminus C$ | $A \setminus (B \setminus C)$ | $A \setminus B$ | $A \cap C$ | $(A \setminus B) \cup (A \cap C)$ |
|:-:|:-:|:-:|:-:|:-:|:-:|
| $000$ | $0$ | $0$ | $0$ | $0$ | $0$ |
| $001$ | $0$ | $0$ | $0$ | $0$ | $0$ |
| $010$ | $1$ | $0$ | $0$ | $0$ | $0$ |
| $011$ | $0$ | $0$ | $0$ | $0$ | $0$ |
| $100$ | $0$ | $1$ | $1$ | $0$ | $1$ |
| $101$ | $0$ | $1$ | $1$ | $1$ | $1$ |
| $110$ | $1$ | $0$ | $0$ | $0$ | $0$ |
| $111$ | $0$ | $1$ | $0$ | $1$ | $1$ |

Третий и последний столбцы совпадают во всех строках. Цепочка короче, когда видно, какие тождества применять; таблица работает всегда, механически, и в случае неверного тождества сама показывает контрпример.
:::

```{.tikz #fig:lec14:regions caption="Слева: восемь областей диаграммы трех множеств, область подписана строкой $\alpha\beta\gamma$ принадлежности $A$, $B$, $C$. Справа: закрашено $A \setminus (B \setminus C)$ — области $100$, $101$, $111$"}
\begin{tikzpicture}[scale=0.85, set/.style={draw, thick}, rl/.style={font=\scriptsize}]
  \def\A{(-0.5,0.3) circle (1)}
  \def\B{(0.5,0.3) circle (1)}
  \def\C{(0,-0.5) circle (1)}
  \draw (-2.1,-1.75) rectangle (2.1,1.55);
  \draw[set] \A; \draw[set] \B; \draw[set] \C;
  \node at (-1.35,1.05) {$A$}; \node at (1.35,1.05) {$B$}; \node at (0.95,-1.35) {$C$};
  \node[rl] at (-1.0,0.55) {100}; \node[rl] at (1.0,0.55) {010}; \node[rl] at (0,-1.1) {001};
  \node[rl] at (0,0.8) {110}; \node[rl] at (-0.62,-0.35) {101}; \node[rl] at (0.62,-0.35) {011};
  \node[rl] at (0,0.02) {111}; \node[rl] at (-1.75,-1.45) {000};
  \begin{scope}[xshift=5.6cm]
    \fill[nbblue!35] \A; \fill[white] \B;
    \begin{scope} \clip \A; \fill[nbblue!35] \C; \end{scope}
    \draw (-2.1,-1.75) rectangle (2.1,1.55);
    \draw[set] \A; \draw[set] \B; \draw[set] \C;
    \node at (-1.35,1.05) {$A$}; \node at (1.35,1.05) {$B$}; \node at (0.95,-1.35) {$C$};
    \node[rl] at (-1.0,0.55) {100}; \node[rl] at (-0.62,-0.35) {101}; \node[rl] at (0,0.02) {111};
  \end{scope}
\end{tikzpicture}
```

::: {.remark #rem:lec14:minus tag="частое заблуждение"}
«*$(A \cup B) \setminus B = A$: добавили $B$ и убрали $B$ — как $(a + b) - b = a$.*» Нет: при $A = B = \{1\}$ слева $\{1\} \setminus \{1\} = \varnothing$, а справа $\{1\}$. Объединение «склеивает» общие элементы: элементы $A \cap B$ при вычитании $B$ уходят вместе с $B$. Верно $(A \cup B) \setminus B = A \setminus B$, и это равно $A$ ровно тогда, когда $A \cap B = \varnothing$.
:::

::: {.remark #rem:lec14:relative-demorgan tag="подводный камень"}
Законы де Моргана верны и для разности без всякого универсума:
$$A \setminus (B \cup C) = (A \setminus B) \cap (A \setminus C), \qquad A \setminus (B \cap C) = (A \setminus B) \cup (A \setminus C).$$
Ошибка — сохранить знак операции: «$A \setminus (B \cup C) = (A \setminus B) \cup (A \setminus C)$» неверно, при $A = B = \{1\}$, $C = \varnothing$ слева $\varnothing$, справа $\{1\}$.

Механизм тот же, что у отрицания: «не лежит ни в $B$, ни в $C$» — это «не в $B$ *и* не в $C$».

Доказательство: положим $U = A \cup B \cup C$; тогда
$$\begin{aligned}
A \setminus (B \cup C) &= A \cap \overline{B \cup C} = A \cap \bar B \cap \bar C\\
&= (A \cap \bar B) \cap (A \cap \bar C)
\end{aligned}$$
по де Моргану, ассоциативности, коммутативности и идемпотентности $A \cap A = A$; второе — так же, через дистрибутивность.
:::

Тождества и лемму [-@lem:lec14:subset-equiv] можно комбинировать.

::: {.example #ex:lec14:sup}
Если $A \subseteq C$ и $B \subseteq C$, то $A \cup B \subseteq C$.

*Решение поэлементно.* Пусть $x \in A \cup B$. Если $x \in A$, то $x \in C$, так как $A \subseteq C$; если $x \in B$ — так как $B \subseteq C$.

*Решение через тождества.* $C = A \cup C = A \cup (B \cup C) = (A \cup B) \cup C$, и по лемме [-@lem:lec14:subset-equiv] $A \cup B \subseteq C$.

Итак, $A \cup B$ — наименьшее множество, содержащее и $A$, и $B$. Двойственно, $A \cap B$ — наибольшее множество, содержащееся и в $A$, и в $B$.
:::

У включения есть еще две полезные формы — через разность и через дополнения.

::: {.example #ex:lec14:subset-forms}
Для $A, B \subseteq U$ равносильны: (1) $A \subseteq B$; (4) $A \setminus B = \varnothing$; (5) $\bar B \subseteq \bar A$.

*Решение.* (1) $\Rightarrow$ (4). По лемме [-@lem:lec14:subset-equiv] $A = A \cap B$. Применяем тождества из теоремы [-@thm:lec14:identities]:
$$
\begin{aligned}
A \setminus B &= (A \cap B) \cap \bar B \\
              &= A \cap (B \cap \bar B) = \varnothing.
\end{aligned}
$$

$(4) \Rightarrow (1)$. Раскрываем пересечение с $U = B \cup \bar B$:
$$
\begin{aligned}
A &= (A \cap B) \cup (A \cap \bar B) \\
  &= (A \cap B) \cup \varnothing = A \cap B.
\end{aligned}
$$
По лемме [-@lem:lec14:subset-equiv] $A \subseteq B$.

$(1) \Leftrightarrow (5)$. По уже доказанному $\bar B \subseteq \bar A$ равносильно $\bar B \cap A = \varnothing$, то есть $A \setminus B = \varnothing$.

Форма (5) — теоретико-множественный вариант контрапозиции из лекции 1: «если $x \in A$, то $x \in B$» равносильно «если $x \notin B$, то $x \notin A$». Пример: $\{1\} \subseteq \{1, 2\}$ в $U = \{1, 2, 3\}$, и действительно $\overline{\{1, 2\}} = \{3\} \subseteq \{2, 3\} = \overline{\{1\}}$.
:::

# Практика

::: {.problem #prob:lec14:nonempty}
Докажи, что не существует множества $S$, такого что для каждого $x$: $x \in S \iff x \ne \varnothing$ (множества всех непустых множеств). Реши двумя способами: с аксиомой [-@ax:lec13:foundation] и без неё.
:::

::: solution
*Способ 1 (цепочка).* Множество $\{\varnothing\}$ непусто, поэтому $\{\varnothing\} \in S$. Значит, $S$ непусто, и по свойству $S$ получаем $S \in S$ — противоречие с утверждением [-@prop:lec13:not-self].

*Способ 2 (прием Рассела, замечание [-@rem:lec14:nonexistence]).* *Ключ:* рассмотреть $R_S = \{x \in S \mid x \notin x\}$. По следствию [-@cor:lec14:no-universal] $R_S \notin S$, а по свойству $S$ это значит, что $R_S = \varnothing$. Но $\{\varnothing\} \in S$ и $\{\varnothing\} \notin \{\varnothing\}$ (иначе $\{\varnothing\} = \varnothing$, а у $\{\varnothing\}$ есть элемент). Поэтому $\{\varnothing\} \in R_S$ и $R_S \ne \varnothing$ — противоречие.

Первый способ короче, второй не опирается на аксиому основания и поэтому годится, если её запрещено использовать.
:::

::: {.problem #prob:lec14:powerset-list}
Выпиши все элементы $\mathcal{P}(A)$ для $A = \{\varnothing, \{\varnothing\}, \{\{\varnothing\}\}\}$.
:::

::: solution
Обозначим $a = \varnothing$, $b = \{\varnothing\}$, $c = \{\{\varnothing\}\}$. Все три элемента различны. Чтобы ничего не пропустить, переберем подмножества по размеру: одно пустое, три одноэлементных, три двухэлементных и само $A$.

*Ответ:* $\mathcal{P}(A) = \{\varnothing, \{a\}, \{b\}, \{c\}, \{a, b\}, \{a, c\}, \{b, c\}, A\}$.
:::

::: {.problem #prob:lec14:builder}
Запиши множество всех двухэлементных подмножеств $X$ в виде $\{Y \in A \mid \varphi(Y)\}$ без подсчета элементов.
:::

::: solution
*Ключ:* раз $Y \subseteq X$, то $Y \in \mathcal{P}(X)$, поэтому выделяем из $\mathcal{P}(X)$. Условие «ровно два элемента» записываем как $Y = \{a, b\}$ при $a \ne b$. Если $a = b$, то $\{a, b\}$ одноэлементно (замечание [-@rem:lec13:pair-collapse]).

*Ответ:* $\{Y \in \mathcal{P}(X) \mid \exists a\, \exists b\, (a \ne b \wedge Y = \{a, b\})\}$.
:::

::: {.problem #prob:lec14:powerset-mono}
Докажи, что если $A \subseteq B$, то $\mathcal{P}(A) \subseteq \mathcal{P}(B)$. Верно ли обратное?
:::

::: solution
Пусть $A \subseteq B$ и $X \in \mathcal{P}(A)$, то есть $X \subseteq A$ (аксиома [-@ax:lec14:powerset]). По транзитивности включения (лемма [-@lem:lec13:subset]) $X \subseteq B$, то есть $X \in \mathcal{P}(B)$. Обратно, пусть $\mathcal{P}(A) \subseteq \mathcal{P}(B)$.

*Ключ:* $A \in \mathcal{P}(A)$, поэтому $A \in \mathcal{P}(B)$, то есть $A \subseteq B$.

*Ответ:* Обратное тоже верно.
:::

::: {.problem #prob:lec14:lnp-formula}
Принцип наименьшего числа — утверждение [-@prop:lec04:lnp].

- (а) Запиши его одной формулой с ограниченными кванторами по $\mathcal{P}(\N)$ и по $X$.
- (б) Построй отрицание этой формулы так, чтобы $\neg$ не стояло перед кванторами.
- (в) Почему формула становится ложной, если заменить $\N$ на $\Z$?
- (г) Почему она становится ложной, если убрать условие $X \ne \varnothing$?
:::

::: solution
(а) «Каждое непустое подмножество $\N$» — это $\forall X \in \mathcal{P}(\N)$ с посылкой $X \ne \varnothing$; «в $X$ есть элемент, не больший всех элементов $X$» — $\exists n \in X\ \forall m \in X\ (n \le m)$.

(б) Отрицание строим по утверждению [-@prop:lec13:bounded-neg]: $\forall X \in \mathcal{P}(\N)$ меняется на $\exists X \in \mathcal{P}(\N)$, импликация $P \to Q$ — на $P \wedge \neg Q$, $\exists n \in X\ \forall m \in X$ — на $\forall n \in X\ \exists m \in X$, а $n \le m$ — на $m < n$.

(в) *Ключ:* чтобы опровергнуть формулу, достаточно предъявить одно $X$, удовлетворяющее отрицанию. Для $\mathcal{P}(\Z)$ годится $X = \Z$: оно непусто, и для каждого $n \in \Z$ есть $m = n - 1 \in \Z$ с $m < n$.

(г) Если убрать посылку $X \ne \varnothing$, при $X = \varnothing$ формула требует $\exists n \in \varnothing\ \dots$, а это ложно (замечание [-@rem:lec13:bounded-empty]); условие непустоты в ПНЧ необходимо.

*Ответ:*

- (а) $\forall X \in \mathcal{P}(\N)\ \bigl(X \ne \varnothing \to \exists n \in X\ \forall m \in X\ (n \le m)\bigr)$;
- (б) $\exists X \in \mathcal{P}(\N)\ \bigl(X \ne \varnothing \wedge \forall n \in X\ \exists m \in X\ (m < n)\bigr)$;
- (в) контрпример $X = \Z$;
- (г) контрпример $X = \varnothing$.
:::

::: {.problem #prob:lec14:union-twice}
Вычисли $\bigcup\bigcup A$ для $A = \{\{\{1, 2\}\}, \{\{2, 3\}, \varnothing\}\}$.
:::

::: solution
Первое объединение дает $\bigcup A = \{\{1, 2\}, \{2, 3\}, \varnothing\}$. При втором объединении $\varnothing$ ничего не добавляет, а число $2$ входит в результат один раз.

*Ответ:* $\{1, 2, 3\}$.
:::

::: {.problem #prob:lec14:union-in-diff}
Может ли быть так, что $A \cup B \in A \setminus B$?
:::

::: solution
*Ключ:* если $x \in A$ и $A \subseteq C$, то $x \in C$ — принадлежность «переносится» на надмножество. Пусть $A \cup B \in A \setminus B$. Тогда, в частности, $A \cup B \in A$. По лемме [-@lem:lec14:basic-incl] $A \subseteq A \cup B$, поэтому $A \cup B \in A \cup B$. Это противоречит утверждению [-@prop:lec13:not-self]: множество не может быть своим элементом. Условие $A \cup B \notin B$ даже не понадобилось.

*Ответ:* Нет, ни при каких $A$, $B$.
:::

::: {.problem #prob:lec14:powerset-ops}
- (а) Всегда ли $\mathcal{P}(A \cap B) = \mathcal{P}(A) \cap \mathcal{P}(B)$?
- (б) Всегда ли $\mathcal{P}(A \cup B) = \mathcal{P}(A) \cup \mathcal{P}(B)$?
:::

::: solution
(а) Для каждого $X$:
$$\begin{aligned}
X \in \mathcal{P}(A \cap B) &\iff X \subseteq A \cap B \iff X \subseteq A \wedge X \subseteq B\\
&\iff X \in \mathcal{P}(A) \cap \mathcal{P}(B).
\end{aligned}$$
*Ключ:* средний переход — «$X \subseteq A \cap B$ тогда и только тогда, когда каждый элемент $X$ лежит и в $A$, и в $B$» ($\forall$ переставляется с $\wedge$, замечание [-@rem:lec02:distribute]).

(б) *Ключ:* для объединения переход не работает — $\forall$ не переставляется с $\vee$: «каждый элемент $X$ лежит в $A$ или в $B$» не означает «все в $A$ или все в $B$». При $A = \{1\}$, $B = \{2\}$ множество $\{1, 2\} \in \mathcal{P}(A \cup B)$, но $\{1, 2\} \notin \mathcal{P}(A) \cup \mathcal{P}(B) = \{\varnothing, \{1\}, \{2\}\}$.

Включение $\mathcal{P}(A) \cup \mathcal{P}(B) \subseteq \mathcal{P}(A \cup B)$ верно по транзитивности включения.

Если $A \subseteq B$, обе части равны $\mathcal{P}(B)$ (так как $\mathcal{P}(A) \subseteq \mathcal{P}(B)$).

Обратно, из равенства и $A \cup B \in \mathcal{P}(A \cup B)$ следует $A \cup B \in \mathcal{P}(A)$ или $A \cup B \in \mathcal{P}(B)$, то есть $B \subseteq A$ или $A \subseteq B$.

*Ответ:*

- (а) Да, всегда;
- (б) Нет: верно только $\mathcal{P}(A) \cup \mathcal{P}(B) \subseteq \mathcal{P}(A \cup B)$; равенство выполнено тогда и только тогда, когда $A \subseteq B$ или $B \subseteq A$. Контрпример: $A = \{1\}$, $B = \{2\}$.
:::

::: {.problem #prob:lec14:symdiff}
*Симметрической разностью* множеств $A$ и $B$ называется $A \mathbin{\triangle} B := (A \setminus B) \cup (B \setminus A)$. Пусть $n \ge 2$. Всегда ли верно, что
$$(A_1 \cup \ldots \cup A_n) \mathbin{\triangle} (B_1 \cup \ldots \cup B_n) \subseteq (A_1 \mathbin{\triangle} B_1) \cup \ldots \cup (A_n \mathbin{\triangle} B_n)?$$
:::

::: solution
$A \mathbin{\triangle} B$ — элементы, лежащие ровно в одном из двух множеств. Обозначим $A = A_1 \cup \ldots \cup A_n$, $B = B_1 \cup \ldots \cup B_n$ и возьмем произвольный $x \in A \mathbin{\triangle} B$. Пусть, например, $x \in A$ и $x \notin B$ (второй случай, $x \in B \setminus A$, симметричен).

*Ключ:* из $x \in A$ следует $x \in A_i$ для некоторого $i$, а из $x \notin B$ — что $x \notin B_j$ для *всех* $j$, в частности $x \notin B_i$ для того же $i$. Значит, $x \in A_i \setminus B_i \subseteq A_i \mathbin{\triangle} B_i$, и $x$ лежит в правой части.

Обратное включение, вообще говоря, неверно: при $n = 2$, $A_1 = B_2 = \{1\}$, $A_2 = B_1 = \varnothing$ левая часть $\{1\} \mathbin{\triangle} \{1\} = \varnothing$, а правая $\{1\} \cup \{1\} = \{1\}$.

*Ответ:* Да, всегда.
:::

::: {.problem #prob:lec14:identities}
Докажи или опровергни:

- (а) $(A \setminus B) \setminus C = A \setminus (B \cup C)$;
- (б) $A \setminus (B \setminus C) = (A \setminus B) \setminus C$.
:::

::: solution
(а) Поэлементно:
$$\begin{aligned}
x \in (A \setminus B) \setminus C &\iff x \in A \wedge x \notin B \wedge x \notin C\\
&\iff x \in A \wedge \neg(x \in B \vee x \in C)\\
&\iff x \in A \setminus (B \cup C)
\end{aligned}$$
(закон де Моргана).

Цепочкой:
$$(A \cap \bar B) \cap \bar C = A \cap (\bar B \cap \bar C) = A \cap \overline{B \cup C}.$$

(б) *Ключ:* по таблице принадлежности (пример [-@ex:lec14:identity]) левая часть — области $100$, $101$, $111$, а правая $(A \setminus B) \setminus C$ — только область $100$. Расходятся, например, в строке $101$: $x \in A$, $x \notin B$, $x \in C$.

Отсюда контрпример $U = \{1\}$, $A = C = \{1\}$, $B = \varnothing$: $A \setminus (B \setminus C) = \{1\} \setminus \varnothing = \{1\}$, а $(A \setminus B) \setminus C = \{1\} \setminus \{1\} = \varnothing$. Поэтому в «$A \setminus B \setminus C$» скобки опускать нельзя (замечание [-@rem:lec14:parens]).
:::

::: {.problem #prob:lec14:union-power}
- (а) Докажи, что $\bigcup \mathcal{P}(A) = A$.
- (б) Докажи, что $A \subseteq \mathcal{P}(\bigcup A)$.
- (в) Верно ли, что $\mathcal{P}(\bigcup A) = A$ для любого $A$?
:::

::: solution
(а) «$\subseteq$»: если $x \in \bigcup \mathcal{P}(A)$, то $x \in \alpha$ для некоторого $\alpha \in \mathcal{P}(A)$, то есть $\alpha \subseteq A$, откуда $x \in A$. «$\supseteq$»: если $x \in A$, то свидетель — $\alpha = A$: $x \in A$ и $A \in \mathcal{P}(A)$.

*Ключ:* в $\mathcal{P}(A)$ всегда есть само $A$ — самый большой «мешок».

(б) Пусть $\alpha \in A$. Каждый элемент $x \in \alpha$ лежит в $\bigcup A$ (свидетель — $\alpha$), значит, $\alpha \subseteq \bigcup A$, то есть $\alpha \in \mathcal{P}(\bigcup A)$.

(в) Для $A = \{\{1\}\}$: $\bigcup A = \{1\}$ (пример [-@ex:lec14:union]), $\mathcal{P}(\{1\}) = \{\varnothing, \{1\}\}$, а $\varnothing \notin A$, так что здесь включение строгое.

Равенство бывает ровно при $A = \mathcal{P}(Y)$: тогда по доказанному $\bigcup A = Y$ и $\mathcal{P}(\bigcup A) = A$ (например, $A = \{\varnothing\} = \mathcal{P}(\varnothing)$); обратно, если $\mathcal{P}(\bigcup A) = A$, то $A = \mathcal{P}(Y)$ при $Y = \bigcup A$.

*Ответ:* (в) в общем случае неверно: при $A = \{\{1\}\}$ получаем $\mathcal{P}(\bigcup A) = \{\varnothing, \{1\}\} \ne A$. Равенство выполнено тогда и только тогда, когда $A = \mathcal{P}(Y)$ для некоторого $Y$.
:::

::: {.problem #prob:lec14:infinite}
Пусть $I_n = \{x \in \R \mid 0 < x < \frac1n\}$ для $n \in \N_+$. Найди:

- (а) $\bigcup_{n \in \N_+} [\frac1n, 2]$;
- (б) $\bigcap_{n \in \N_+} I_n$.
:::

::: solution
(а) «$\subseteq$»: если $\frac1n \le x \le 2$, то $0 < x \le 2$. «$\supseteq$»: пусть $0 < x \le 2$.

*Ключ:* подобрать номер под $x$ — возьмем $n \in \N_+$ с $n \ge \frac1x$; тогда $\frac1n \le x$, и $x \in [\frac1n, 2]$. Точка $0$ не лежит ни в одном отрезке, поэтому в объединение не входит.

(б) Пересечение (замечание [-@rem:lec14:indexed]; семейство непусто). Пусть $x$ лежит во всех $I_n$. Из $x \in I_1$ получаем $x > 0$; но тогда для $n \in \N_+$ с $n \ge \frac1x$ имеем $x \ge \frac1n$, и $x \notin I_n$ — противоречие.

Каждое $I_n$ непусто, и любые несколько из них имеют общую точку (множество с наибольшим номером лежит во всех остальных), а пересечение всех пусто.

*Ответ:*

- (а) $\bigcup_{n \in \N_+} [\frac1n, 2] = \{x \in \R \mid 0 < x \le 2\}$;
- (б) $\bigcap_{n \in \N_+} I_n = \varnothing$.
:::

::: {.problem #prob:lec14:disjoint-diff}
Докажи, что $A \setminus B = A$ тогда и только тогда, когда $A$ и $B$ не пересекаются, двумя способами: через произвольный элемент и через тождества.
:::

::: solution
*Поэлементно.* «$\Rightarrow$»: пусть $A \setminus B = A$ и $x \in A \cap B$. Тогда $x \in A = A \setminus B$, то есть $x \notin B$, — противоречие с $x \in B$; значит, $A \cap B = \varnothing$.

«$\Leftarrow$»: $A \setminus B \subseteq A$ по лемме [-@lem:lec14:basic-incl]; обратно, если $x \in A$, то $x \notin B$ (иначе $x \in A \cap B = \varnothing$), и $x \in A \setminus B$.

*Через тождества* (универсум $U = A \cup B$).

*Ключ:* разложить $A$ на две части, «в $B$» и «вне $B$»: $A = A \cap U = A \cap (B \cup \bar B) = (A \cap B) \cup (A \setminus B)$.

«$\Leftarrow$»: при $A \cap B = \varnothing$ получаем $A = \varnothing \cup (A \setminus B) = A \setminus B$.

«$\Rightarrow$»: при $A \setminus B = A$ имеем $A \cap B = (A \setminus B) \cap B = \varnothing$ по лемме [-@lem:lec14:basic-incl].
:::

# Итоги

- Свойство без объемлющего множества еще не задает множество: $\{x \mid x \notin x\}$ не существует, поэтому нет и множества всех множеств.
- Элементы $\mathcal{P}(A)$ — подмножества $A$; среди них всегда есть $\varnothing$ и само $A$, поэтому $\mathcal{P}(\varnothing) = \{\varnothing\}$ непусто.
- Объединение семейства $\bigcup A$ состоит из элементов элементов $A$. Оно может быть множеством другого вида, чем члены семейства: отрезки $[0, 1 - \frac1n]$ дают полуинтервал $[0, 1)$.
- Операции $\cup$, $\cap$, $\setminus$ и дополнение — это связки $\vee$, $\wedge$, «и не», $\neg$ над утверждениями о принадлежности, поэтому каждое тождество алгебры множеств — переписанная логическая эквивалентность.
- Дополнение имеет смысл только относительно универсума: у четных натуральных чисел оно разное в $\N$ и в $\Z$.
- Любое тождество алгебры множеств проверяется таблицей принадлежности из $2^k$ строк, а строка, где части расходятся, дает контрпример: $(A \cup B) \setminus B = A \setminus B$, а не $A$.
- Включение $A \subseteq B$ можно заменить равенством ($A \cap B = A$, $A \cup B = B$, $A \setminus B = \varnothing$) и дальше работать тождествами, не разбирая элементов.
- При вычитании объединения или пересечения операция меняется на двойственную: $A \setminus (B \cup C) = (A \setminus B) \cap (A \setminus C)$.
