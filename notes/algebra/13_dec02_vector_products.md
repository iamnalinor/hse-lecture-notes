---
course: algebra
lecture: 13
date: 2026-12-02
title: Ориентация, векторное и смешанное произведения. Декартова система координат
---

# Контекст

В лекции 12 введено скалярное произведение векторов: по нему вычисляются длины и углы, а в ортонормированном базисе — по формуле $x_1 y_1 + x_2 y_2 + x_3 y_3$ (следствие [-@cor:lec12:onb]). Там же доказано, что базис пространства — любые три некомпланарных вектора, а компланарность векторов, заданных координатами, проверяется определителем из этих координат (следствие [-@cor:lec12:coplanar-det]). Что этот определитель означает геометрически, покажут два новых произведения векторов. Векторное произведение дает вектор, перпендикулярный двум данным, длина которого равна площади параллелограмма на них. Смешанное произведение дает число — объем параллелепипеда со знаком, и в правом ортонормированном базисе оно совпадает с тем самым определителем. Чтобы определить оба, понадобится понятие ориентации: «правая» и «левая» тройки векторов. В конце лекции введем декартову систему координат, в которой точки задаются числами; это подготовка к уравнениям плоскостей и прямых в лекции 14.

# После прочтения ты сможешь

- определять, правая или левая тройка векторов, по знаку смешанного произведения;
- вычислять векторное произведение в координатах правого ортонормированного базиса, находить площадь и высоту треугольника;
- упрощать выражения с векторными произведениями, пользуясь антикоммутативностью и линейностью, доказывать векторные тождества и решать уравнение $[\vec a, \vec x] = \vec b$;
- вычислять смешанное произведение, объемы параллелепипеда (в том числе в произвольном базисе) и тетраэдра, высоту тетраэдра и проверять компланарность;
- находить координаты точки, делящей отрезок в данном отношении, и восстанавливать конец отрезка по середине.

# Теория

## Ориентация тройки векторов {#sec:lec13:orientation}

Вектор положительной длины, перпендикулярный двум неколлинеарным векторам $\vec a$ и $\vec b$, определен своей длиной не однозначно: таких векторов два, $\vec c$ и $-\vec c$, они смотрят в разные стороны от плоскости $\vec a, \vec b$. Чтобы выбрать один, нужно уметь различать «стороны» пространства. Это и делает ориентация.

::: {.definition #def:lec13:orientation title="правая и левая тройки"}
Пусть $\vec a, \vec b, \vec c$ — упорядоченная тройка некомпланарных векторов, отложенных от одной точки. Тройка называется *правой*, если с конца вектора $\vec c$ кратчайший поворот от $\vec a$ к $\vec b$ виден против часовой стрелки, и *левой* — если по часовой (рис. [-@fig:lec13:orientation]). Базис называется правым (левым), если тройка его векторов правая (левая).
:::

Правило правой руки: если большой палец правой руки направить по $\vec a$, указательный — по $\vec b$, то средний, согнутый перпендикулярно им, укажет в ту же сторону от плоскости $\vec a, \vec b$, что и $\vec c$ у правой тройки. Обычно базис $\vec i, \vec j, \vec k$ (ось $x$ вправо, ось $y$ вглубь, ось $z$ вверх) выбирают правым.

```{.tikz #fig:lec13:orientation caption="Обе схемы показаны с одного внешнего ракурса — сверху от плоскости $\\vec a, \\vec b$, поэтому дуга от $\\vec a$ к $\\vec b$ на обеих нарисована против часовой стрелки. Слева $\\vec c$ направлен вверх (правая тройка: взгляд с его конца совпадает с видом сверху). Справа $\\vec c$ направлен вниз (левая тройка: с его конца на плоскость смотрят снизу, и тот же поворот виден по часовой стрелке)"}
\begin{tikzpicture}[scale=1.15]
  \begin{scope}
    \fill[nbgray!15] (-0.3,-0.25) -- (2.6,-0.25) -- (3.5,1.15) -- (0.6,1.15) -- cycle;
    \draw[very thick, nbblue, -{Stealth}] (0,0) -- (2.1,0) node[below] {$\vec a$};
    \draw[very thick, nbblue, -{Stealth}] (0,0) -- (1.4,0.93) node[above left] {$\vec b$};
    \draw[very thick, nbred, -{Stealth}] (0,0) -- (0,1.8) node[left] {$\vec c$};
    \draw[nbgreen, very thick, ->] (1.0,0) arc[start angle=0, end angle=33.6, radius=1.0];
    \node[nbgray, right, font=\footnotesize] at (0.08,1.72) {взгляд сверху};
    \node[nbred, align=center] at (2.1,1.45) {правая};
  \end{scope}
  \begin{scope}[xshift=5.2cm]
    \fill[nbgray!15] (-0.3,-0.25) -- (2.6,-0.25) -- (3.5,1.15) -- (0.6,1.15) -- cycle;
    \draw[very thick, nbblue, -{Stealth}] (0,0) -- (2.1,0) node[below] {$\vec a$};
    \draw[very thick, nbblue, -{Stealth}] (0,0) -- (1.4,0.93) node[above left] {$\vec b$};
    \draw[very thick, nbred, -{Stealth}] (0,0) -- (0,-1.5) node[left] {$\vec c$};
    \draw[nbgreen, very thick, ->] (1.0,0) arc[start angle=0, end angle=33.6, radius=1.0];
    \node[nbgray, right, font=\footnotesize] at (0.08,-1.4) {взгляд снизу};
    \node[nbred, align=center] at (2.1,1.45) {левая};
  \end{scope}
\end{tikzpicture}
```

Определение наглядное, и его свойства тоже принимаются из геометрии, без формального доказательства (строгое определение ориентации через знак определителя будет в курсе линейных пространств).

::: {.remark #rem:lec13:orientation-facts title="свойства ориентации"}
Для некомпланарной тройки $\vec a, \vec b, \vec c$:

1. *циклическая перестановка* не меняет ориентацию: тройки $(\vec a, \vec b, \vec c)$, $(\vec b, \vec c, \vec a)$, $(\vec c, \vec a, \vec b)$ одной ориентации;
2. перестановка двух векторов меняет ориентацию: $(\vec b, \vec a, \vec c)$ — противоположной ориентации;
3. замена одного вектора на противоположный меняет ориентацию: $(\vec a, \vec b, -\vec c)$ — противоположной ориентации;
4. если $\vec c$ и $\vec c\,'$ лежат по одну сторону от плоскости векторов $\vec a, \vec b$, то тройки $(\vec a, \vec b, \vec c)$ и $(\vec a, \vec b, \vec c\,')$ одной ориентации.

Свойство 3 видно на рис. [-@fig:lec13:orientation]; свойство 4 — его обобщение: ориентация зависит только от того, с какой стороны плоскости $\vec a, \vec b$ лежит $\vec c$. Свойство 1 проверяется на базисе: $\vec i, \vec j, \vec k$ правая, и $\vec j, \vec k, \vec i$ тоже — с конца $\vec i$ поворот от $\vec j$ к $\vec k$ виден против часовой стрелки. Свойство 2 наглядно: при перестановке $\vec a$ и $\vec b$ кратчайший поворот от первого вектора ко второму меняет направление, а $\vec c$ остается на месте.
:::

::: {.remark #rem:lec13:coplanar-no-orientation tag="корнер-кейс"}
У компланарной тройки ориентации нет: все три вектора лежат в некоторой общей плоскости (при коллинеарных $\vec a$ и $\vec b$ они вообще не задают единственную плоскость и кратчайший поворот), так что «сторон» нет, и тройка не правая и не левая. Поэтому в определениях ниже компланарный случай всегда разбирается отдельно.
:::

## Векторное произведение {#sec:lec13:cross}

::: {.definition #def:lec13:cross title="векторное произведение"}
*Векторным произведением* векторов $\vec a$ и $\vec b$ называется вектор $\vec c = [\vec a, \vec b]$, для которого:

1. $|\vec c| = |\vec a| \, |\vec b| \sin \varphi$, где $\varphi = \angle(\vec a, \vec b)$;
2. $\vec c \perp \vec a$ и $\vec c \perp \vec b$;
3. если $\vec c \ne \vec 0$, то тройка $\vec a, \vec b, \vec c$ правая.

Если $\vec a$ или $\vec b$ нулевой, $[\vec a, \vec b] = \vec 0$.
:::

::: {.remark #rem:lec13:cross-notation tag="соглашение курса"}
Векторное произведение обозначают $[\vec a, \vec b]$ или $\vec a \times \vec b$; обе записи общеприняты, в этих конспектах — квадратные скобки. Скобки не путать со скалярным произведением $(\vec a, \vec b)$: в квадратных — вектор, в круглых — число.
:::

Каждое условие нужно. Для неколлинеарных $\vec a$ и $\vec b$ без условия 3 подошли бы два противоположных вектора, а без условия 2 — любой вектор нужной длины из полупространства, в котором тройка $\vec a, \vec b, \vec c$ правая. Условие 1 задает длину, и она имеет смысл: $|\vec a| \, |\vec b| \sin \varphi$ — площадь параллелограмма со сторонами $\vec a$ и $\vec b$, основание $|\vec a|$ на высоту $|\vec b| \sin \varphi$ (рис. [-@fig:lec13:cross]). Так, $[\vec i, \vec j] = \vec k$ в правом ортонормированном базисе: длина $1 \cdot 1 \cdot \sin \frac{\pi}{2} = 1$, перпендикуляр к $\vec i$ и $\vec j$ — это $\pm \vec k$, а правая тройка $\vec i, \vec j, \vec k$ выбирает знак «$+$».

```{.tikz #fig:lec13:cross caption="Векторное произведение: $[\\vec a, \\vec b]$ перпендикулярен плоскости параллелограмма на $\\vec a$, $\\vec b$, его длина равна площади $S = |\\vec a| \\, |\\vec b| \\sin\\varphi$, тройка $\\vec a, \\vec b, [\\vec a, \\vec b]$ правая"}
\begin{tikzpicture}[scale=1.25]
  \fill[nbblue!12] (0,0) -- (2.4,0) -- (3.4,0.8) -- (1.0,0.8) -- cycle;
  \draw[aux] (2.4,0) -- (3.4,0.8) -- (1.0,0.8);
  \draw[very thick, nbblue, -{Stealth}] (0,0) -- (2.4,0) node[below] {$\vec a$};
  \draw[very thick, nbblue, -{Stealth}] (0,0) -- (1.0,0.8) node[above left] {$\vec b$};
  \draw[nbred, ->] (0.55,0) arc[start angle=0, end angle=38.7, radius=0.55];
  \node[nbred] at (0.72,0.2) {$\varphi$};
  \draw[very thick, nbred, -{Stealth}] (0,0) -- (0,2.1) node[left] {$[\vec a, \vec b]$};
  \node[nbblue] at (2.45,0.45) {$S$};
\end{tikzpicture}
```

::: {.proposition #prop:lec13:collinear title="критерий коллинеарности"}
$[\vec a, \vec b] = \vec 0$ тогда и только тогда, когда $\vec a$ и $\vec b$ коллинеарны. Площадь параллелограмма на векторах $\vec a$, $\vec b$ равна $|[\vec a, \vec b]|$, площадь треугольника — $\frac12 |[\vec a, \vec b]|$.
:::

::: proof
Если один из векторов нулевой, обе части верны. Иначе $|[\vec a, \vec b]| = |\vec a| \, |\vec b| \sin \varphi$ равна нулю ровно тогда, когда $\sin \varphi = 0$, то есть $\varphi = 0$ или $\pi$ — векторы коллинеарны. Площади — по формуле «основание на высоту» (рис. [-@fig:lec13:cross]); треугольник — половина параллелограмма.
:::

В частности, $[\vec a, \vec a] = \vec 0$ для любого $\vec a$.

::: {.remark #rem:lec13:cross-zero-trap tag="частое заблуждение"}
«*Если $[\vec a, \vec b] = \vec 0$, то один из векторов нулевой.*» Нет: $[\vec a, 2\vec a] = \vec 0$ при любом $\vec a \ne \vec 0$. Векторное произведение обнуляется на коллинеарных векторах, так же как скалярное — на перпендикулярных. Поэтому из $[\vec a, \vec b] = [\vec a, \vec c]$ не следует $\vec b = \vec c$: следует лишь, что $\vec b - \vec c$ коллинеарен $\vec a$.
:::

## Смешанное произведение и объем {#sec:lec13:mixed}

::: {.definition #def:lec13:mixed title="смешанное произведение"}
*Смешанным произведением* упорядоченной тройки векторов $\vec a, \vec b, \vec c$ называется число
$$\langle \vec a, \vec b, \vec c \rangle = \big([\vec a, \vec b], \vec c\big).$$
:::

::: {.theorem #thm:lec13:volume title="геометрический смысл смешанного произведения"}
Если $\vec a, \vec b, \vec c$ компланарны, то $\langle \vec a, \vec b, \vec c \rangle = 0$. Если нет, то $|\langle \vec a, \vec b, \vec c \rangle| = V$ — объем параллелепипеда на векторах $\vec a, \vec b, \vec c$, причем $\langle \vec a, \vec b, \vec c \rangle = V$ для правой тройки и $-V$ для левой.
:::

::: proof
*Идея:* объем — площадь основания на высоту; площадь дает длина $[\vec a, \vec b]$, высоту — проекция $\vec c$ на направление $[\vec a, \vec b]$, а знак проекции — сторона, с которой лежит $\vec c$.

*Компланарный случай.* Если $\vec a$, $\vec b$ коллинеарны, то $[\vec a, \vec b] = \vec 0$ и произведение нулевое. Иначе $[\vec a, \vec b]$ перпендикулярен плоскости $\vec a, \vec b$, а $\vec c$ лежит в ней, и $([\vec a, \vec b], \vec c) = 0$.

*Некомпланарный случай.* Тогда $\vec a$, $\vec b$ неколлинеарны и $\vec n = [\vec a, \vec b] \ne \vec 0$. По формуле [-@eq:lec12:dot-projection] $\langle \vec a, \vec b, \vec c \rangle = |\vec n| \operatorname{pr}_{\vec n} \vec c$. Здесь $|\vec n| = S$ — площадь основания (утверждение [-@prop:lec13:collinear]), а $|\operatorname{pr}_{\vec n} \vec c| = h$ — высота параллелепипеда, опущенная на это основание, так как $\vec n$ перпендикулярен основанию (рис. [-@fig:lec13:volume]). Значит, $|\langle \vec a, \vec b, \vec c \rangle| = S h = V$. Знак: $\operatorname{pr}_{\vec n} \vec c > 0$ ровно тогда, когда $\vec c$ лежит по ту же сторону от плоскости $\vec a, \vec b$, что и $\vec n$. Тройка $\vec a, \vec b, \vec n$ правая по определению [-@def:lec13:cross], поэтому если $\vec c$ лежит по ту же сторону, что и $\vec n$, то по свойству 4 замечания [-@rem:lec13:orientation-facts] тройка $\vec a, \vec b, \vec c$ правая. Если по другую, то по ту же сторону, что и $\vec n$, лежит $-\vec c$: тройка $\vec a, \vec b, -\vec c$ правая, и по свойству 3 тройка $\vec a, \vec b, \vec c$ левая. Итак, знак произведения «$+$» ровно для правых троек.
:::

```{.tikz #fig:lec13:volume caption="Объем параллелепипеда: площадь основания $S = |[\\vec a, \\vec b]|$, высота $h = |\\operatorname{pr}_{\\vec n} \\vec c|$, где $\\vec n = [\\vec a, \\vec b]$; здесь $\\vec c$ по ту же сторону от основания, что и $\\vec n$, тройка правая и $\\langle \\vec a, \\vec b, \\vec c \\rangle = V > 0$"}
\begin{tikzpicture}[scale=1.2]
  \coordinate (O) at (0,0);
  \coordinate (A) at (2.4,0);
  \coordinate (B) at (1.0,0.8);
  \coordinate (C) at (0.6,1.7);
  \fill[nbblue!12] (O) -- (A) -- ($(A)+(B)$) -- (B) -- cycle;
  \draw[aux] (A) -- ($(A)+(B)$) -- (B);
  \draw[aux] (C) -- ($(C)+(A)$) -- ($(C)+(A)+(B)$) -- ($(C)+(B)$) -- cycle;
  \draw[aux] (A) -- ($(A)+(C)$);
  \draw[aux] (B) -- ($(B)+(C)$);
  \draw[aux] ($(A)+(B)$) -- ($(A)+(B)+(C)$);
  \draw[very thick, nbblue, -{Stealth}] (O) -- (A) node[below] {$\vec a$};
  \draw[very thick, nbblue, -{Stealth}] (O) -- (B) node[below right] {$\vec b$};
  \draw[very thick, nbgreen, -{Stealth}] (O) -- (C) node[left] {$\vec c$};
  \draw[very thick, nbred, -{Stealth}] (O) -- (0,2.3) node[left] {$\vec n = [\vec a, \vec b]$};
  \draw[aux, nbred] (C) -- (0,1.7);
  \draw[nbred, decorate, decoration={brace, amplitude=4pt}] (-0.12,0.05) -- (-0.12,1.65) node[midway, left=4pt] {$h$};
  \node[nbblue] at (2.2,0.45) {$S$};
\end{tikzpicture}
```

На рисунке высота $h$ отложена вдоль $\vec n$: проекция $\vec c$ на прямую вектора $\vec n$.

::: {.corollary #cor:lec13:coplanar title="критерий компланарности; объем тетраэдра"}
1. Векторы $\vec a, \vec b, \vec c$ компланарны тогда и только тогда, когда $\langle \vec a, \vec b, \vec c \rangle = 0$.
2. Некомпланарная тройка правая тогда и только тогда, когда $\langle \vec a, \vec b, \vec c \rangle > 0$.
3. Объем тетраэдра, построенного на векторах $\vec a, \vec b, \vec c$, отложенных от одной вершины, равен $\frac16 |\langle \vec a, \vec b, \vec c \rangle|$.
:::

::: proof
1 и 2 — теорема [-@thm:lec13:volume]: у некомпланарной тройки $V > 0$. 3: объем пирамиды равен $\frac13$ площади основания на высоту; основание тетраэдра — треугольник, половина параллелограмма, высота та же, что у параллелепипеда. Получаем $\frac13 \cdot \frac12 S \cdot h = \frac16 V$.
:::

::: {.remark #rem:lec13:signed-volume}
Смешанное произведение — объем *со знаком*: модуль — объем, знак — ориентация. Поэтому в задачах на объем берут модуль, а в задачах на ориентацию — знак. Ответ «объем тетраэдра равен $-\frac76$» неверен: объем неотрицателен, $-\frac76$ — это $\frac16$ смешанного произведения левой тройки.
:::

## Алгебраические свойства {#sec:lec13:properties}

Из геометрического смысла получаются свойства, которые трудно увидеть из определения векторного произведения напрямую.

::: {.proposition #prop:lec13:mixed-props title="свойства смешанного произведения"}
1. *Цикличность:* $\langle \vec a, \vec b, \vec c \rangle = \langle \vec b, \vec c, \vec a \rangle = \langle \vec c, \vec a, \vec b \rangle$; иначе говоря, $([\vec a, \vec b], \vec c) = (\vec a, [\vec b, \vec c])$.
2. *Кососимметричность:* при перестановке любых двух векторов смешанное произведение меняет знак, например $\langle \vec b, \vec a, \vec c \rangle = -\langle \vec a, \vec b, \vec c \rangle$.
3. *Линейность по каждому аргументу:* например, $\langle \alpha \vec a_1 + \beta \vec a_2, \vec b, \vec c \rangle = \alpha \langle \vec a_1, \vec b, \vec c \rangle + \beta \langle \vec a_2, \vec b, \vec c \rangle$, и так же по второму и третьему.
:::

::: proof
1 и 2. Если тройка компланарна, то компланарна и любая её перестановка, и все произведения нулевые. Иначе все перестановки задают один и тот же параллелепипед, и по теореме [-@thm:lec13:volume] произведения равны $\pm V$ со знаком ориентации. По свойствам 1 и 2 замечания [-@rem:lec13:orientation-facts] циклическая перестановка ориентацию сохраняет, а транспозиция меняет. Равенство $([\vec a, \vec b], \vec c) = (\vec a, [\vec b, \vec c])$: правая часть равна $([\vec b, \vec c], \vec a) = \langle \vec b, \vec c, \vec a \rangle$ по симметричности скалярного произведения.

3. По третьему аргументу: $\langle \vec a, \vec b, \alpha \vec c_1 + \beta \vec c_2 \rangle = ([\vec a, \vec b], \alpha \vec c_1 + \beta \vec c_2)$ — линейность скалярного произведения (утверждение [-@prop:lec12:dot-props]). По первому аргументу — переставим его циклически на третье место, воспользуемся уже доказанным и переставим обратно:
$$\langle \alpha \vec a_1 + \beta \vec a_2, \vec b, \vec c \rangle = \langle \vec b, \vec c, \alpha \vec a_1 + \beta \vec a_2 \rangle = \alpha \langle \vec b, \vec c, \vec a_1 \rangle + \beta \langle \vec b, \vec c, \vec a_2 \rangle = \alpha \langle \vec a_1, \vec b, \vec c \rangle + \beta \langle \vec a_2, \vec b, \vec c \rangle.$$
По второму — так же.
:::

::: {.theorem #thm:lec13:cross-props title="свойства векторного произведения"}
1. *Антикоммутативность:* $[\vec b, \vec a] = -[\vec a, \vec b]$.
2. *Однородность:* $[\lambda \vec a, \vec b] = \lambda [\vec a, \vec b]$.
3. *Дистрибутивность:* $[\vec a_1 + \vec a_2, \vec b] = [\vec a_1, \vec b] + [\vec a_2, \vec b]$.

По второму аргументу однородность и дистрибутивность тоже верны. Вместе пункты 2 и 3 — *линейность*: $[\alpha \vec a_1 + \beta \vec a_2, \vec b] = \alpha [\vec a_1, \vec b] + \beta [\vec a_2, \vec b]$.
:::

::: proof
*Идея:* вектор $\vec d$ равен нулю, если $(\vec d, \vec c) = 0$ для всех $\vec c$ (возьмем $\vec c = \vec d$: $|\vec d|^2 = 0$). Скалярно умножая на произвольный $\vec c$, сводим всё к свойствам смешанного произведения.

1. Для любого $\vec c$: $([\vec b, \vec a] + [\vec a, \vec b], \vec c) = \langle \vec b, \vec a, \vec c \rangle + \langle \vec a, \vec b, \vec c \rangle = 0$ по кососимметричности. Значит, $[\vec b, \vec a] + [\vec a, \vec b] = \vec 0$.

2. Пусть $\vec d = [\lambda \vec a, \vec b] - \lambda [\vec a, \vec b]$. По линейности скалярного произведения и смешанного произведения по первому аргументу для любого $\vec c$
$$(\vec d, \vec c) = \langle \lambda \vec a, \vec b, \vec c \rangle - \lambda \langle \vec a, \vec b, \vec c \rangle = 0,$$
поэтому $\vec d = \vec 0$.

3. Так же для $\vec d = [\vec a_1 + \vec a_2, \vec b] - [\vec a_1, \vec b] - [\vec a_2, \vec b]$: $(\vec d, \vec c) = \langle \vec a_1 + \vec a_2, \vec b, \vec c \rangle - \langle \vec a_1, \vec b, \vec c \rangle - \langle \vec a_2, \vec b, \vec c \rangle = 0$.

По второму аргументу: $[\vec a, \lambda \vec b] = -[\lambda \vec b, \vec a] = -\lambda [\vec b, \vec a] = \lambda [\vec a, \vec b]$ по пунктам 1 и 2; дистрибутивность — так же по пунктам 1 и 3.
:::

На числах: если $|\vec a| = 2$, $|\vec b| = 3$, $\angle(\vec a, \vec b) = \frac{\pi}{6}$, то площадь параллелограмма на векторах $\vec a + 2\vec b$ и $3\vec a - \vec b$ вычисляется без координат. Раскроем по линейности: $[\vec a + 2\vec b, 3\vec a - \vec b] = 3[\vec a, \vec a] - [\vec a, \vec b] + 6[\vec b, \vec a] - 2[\vec b, \vec b] = -[\vec a, \vec b] - 6[\vec a, \vec b] = -7[\vec a, \vec b]$. Площадь $7 |[\vec a, \vec b]| = 7 \cdot 2 \cdot 3 \cdot \frac12 = 21$.

::: {.remark #rem:lec13:not-associative tag="подводный камень"}
Раскрывая скобки, легко «переставить» сомножители, как с числами. Векторное произведение не коммутативно: $[\vec a, \vec b] = -[\vec b, \vec a]$, и потерянный знак меняет ответ. И оно не ассоциативно: $[\vec i, [\vec i, \vec j]] = [\vec i, \vec k] = -\vec j$, а $[[\vec i, \vec i], \vec j] = [\vec 0, \vec j] = \vec 0$. Поэтому запись $\vec a \times \vec b \times \vec c$ без скобок смысла не имеет. Здесь $[\vec i, \vec k] = -[\vec k, \vec i] = -\vec j$ (см. теорему [-@thm:lec13:cross-coords] ниже).
:::

## Произведения в координатах {#sec:lec13:coordinates}

::: {.theorem #thm:lec13:cross-coords title="векторное произведение в правом ортонормированном базисе"}
Пусть $\vec i, \vec j, \vec k$ — правый ортонормированный базис, $\vec a = (a_1, a_2, a_3)$, $\vec b = (b_1, b_2, b_3)$. Тогда
$$[\vec a, \vec b] = (a_2 b_3 - a_3 b_2, \; a_3 b_1 - a_1 b_3, \; a_1 b_2 - a_2 b_1) = \begin{vmatrix} \vec i & \vec j & \vec k \\ a_1 & a_2 & a_3 \\ b_1 & b_2 & b_3 \end{vmatrix}.$$ {#eq:lec13:cross-coords}
:::

::: proof
Сначала произведения базисных векторов. $[\vec i, \vec j] = \vec k$ (разобрано после определения). Тройки $\vec j, \vec k, \vec i$ и $\vec k, \vec i, \vec j$ — циклические перестановки правой, они правые, и тем же рассуждением $[\vec j, \vec k] = \vec i$, $[\vec k, \vec i] = \vec j$. По антикоммутативности $[\vec j, \vec i] = -\vec k$, $[\vec k, \vec j] = -\vec i$, $[\vec i, \vec k] = -\vec j$, а $[\vec i, \vec i] = [\vec j, \vec j] = [\vec k, \vec k] = \vec 0$. По линейности (теорема [-@thm:lec13:cross-props])
$$[\vec a, \vec b] = \sum_{p=1}^{3} \sum_{q=1}^{3} a_p b_q [\vec e_p, \vec e_q], \qquad \vec e_1 = \vec i, \; \vec e_2 = \vec j, \; \vec e_3 = \vec k.$$
Ненулевые слагаемые: $a_1 b_2 \vec k - a_2 b_1 \vec k + a_2 b_3 \vec i - a_3 b_2 \vec i + a_3 b_1 \vec j - a_1 b_3 \vec j$ — это и есть [-@eq:lec13:cross-coords].
:::

Определитель с векторами в первой строке — запоминающая запись, а не определитель в смысле лекции 3 (элементы разной природы). Его «раскрывают по первой строке» (теорема [-@thm:lec05:laplace]): коэффициент при $\vec j$ берется со знаком минус, $-(a_1 b_3 - a_3 b_1) = a_3 b_1 - a_1 b_3$.

::: {.example #ex:lec13:cross}
Найдем $[\vec a, \vec b]$ для $\vec a = (1, 2, 0)$, $\vec b = (0, 1, 3)$ в правом ортонормированном базисе и площадь параллелограмма на этих векторах.

По [-@eq:lec13:cross-coords]: $(2 \cdot 3 - 0 \cdot 1, \; 0 \cdot 0 - 1 \cdot 3, \; 1 \cdot 1 - 2 \cdot 0) = (6, -3, 1)$. Проверка перпендикулярности: $(6, -3, 1) \cdot (1, 2, 0) = 6 - 6 = 0$ и $(6, -3, 1) \cdot (0, 1, 3) = -3 + 3 = 0$. Площадь $|[\vec a, \vec b]| = \sqrt{36 + 9 + 1} = \sqrt{46}$. Проверим по определению: $|\vec a| = \sqrt5$, $|\vec b| = \sqrt{10}$, $(\vec a, \vec b) = 2$, $\cos \varphi = \frac{2}{\sqrt{50}}$, $\sin^2 \varphi = 1 - \frac{4}{50} = \frac{46}{50}$, и $|\vec a| \, |\vec b| \sin \varphi = \sqrt{50} \cdot \sqrt{\frac{46}{50}} = \sqrt{46}$.
:::

::: {.theorem #thm:lec13:mixed-coords title="смешанное произведение в правом ортонормированном базисе"}
В правом ортонормированном базисе для $\vec a = (a_1, a_2, a_3)$, $\vec b = (b_1, b_2, b_3)$, $\vec c = (c_1, c_2, c_3)$
$$\langle \vec a, \vec b, \vec c \rangle = \begin{vmatrix} a_1 & a_2 & a_3 \\ b_1 & b_2 & b_3 \\ c_1 & c_2 & c_3 \end{vmatrix}.$$ {#eq:lec13:mixed-coords}
:::

::: proof
По [-@eq:lec13:cross-coords] и формуле скалярного произведения в ОНБ (следствие [-@cor:lec12:onb])
$$\langle \vec a, \vec b, \vec c \rangle = c_1 (a_2 b_3 - a_3 b_2) + c_2 (a_3 b_1 - a_1 b_3) + c_3 (a_1 b_2 - a_2 b_1),$$
а это разложение определителя [-@eq:lec13:mixed-coords] по третьей строке (теорема [-@thm:lec05:laplace]).
:::

Тем самым определитель из следствия [-@cor:lec12:coplanar-det] получил смысл: в правом ортонормированном базисе это объем со знаком (транспонирование определитель не меняет, так что координаты можно писать строками или столбцами). Для векторов из примера [-@ex:lec13:cross] и $\vec c = (2, 0, 1)$:
$$\langle \vec a, \vec b, \vec c \rangle = \begin{vmatrix} 1 & 2 & 0 \\ 0 & 1 & 3 \\ 2 & 0 & 1 \end{vmatrix} = 1 \cdot 1 - 2 \cdot (0 - 6) + 0 = 13 = \big((6, -3, 1), (2, 0, 1)\big).$$
Тройка правая, объем параллелепипеда $13$, тетраэдра — $\frac{13}{6}$.

::: {.remark #rem:lec13:right-onb-only tag="подводный камень"}
Формулы [-@eq:lec13:cross-coords] и [-@eq:lec13:mixed-coords] верны только в *правом ортонормированном* базисе. В левом ортонормированном базисе $\vec i, \vec j, \vec k$ правая тройка — $\vec i, \vec j, -\vec k$, поэтому $[\vec i, \vec j] = -\vec k$, и обе формулы дают ответ с противоположным знаком. В неортонормированном базисе ломается и модуль: длины и углы там не считаются по координатам без матрицы Грама (замечание [-@rem:lec12:onb-only]).
:::

Остается объяснение определителя из следствия [-@cor:lec12:coplanar-det] в произвольном базисе: как через него выражается смешанное произведение.

::: {.proposition #prop:lec13:mixed-any-basis title="смешанное произведение в любом базисе"}
Пусть $\vec e_1, \vec e_2, \vec e_3$ — произвольный базис, и векторы $\vec a, \vec b, \vec c$ имеют в нём столбцы координат $a$, $b$, $c$. Тогда
$$\langle \vec a, \vec b, \vec c \rangle = \det(a \;\, b \;\, c) \cdot \langle \vec e_1, \vec e_2, \vec e_3 \rangle.$$ {#eq:lec13:mixed-any}
:::

::: proof
*Идея:* как функция столбцов координат смешанное произведение полилинейно и кососимметрично, а такие функции — определитель с множителем.

Для матрицы $X = (x \; y \; z) \in M_3(\R)$ положим $f(X) = \langle \vec x, \vec y, \vec z \rangle$, где $\vec x, \vec y, \vec z$ — векторы с координатными столбцами $x$, $y$, $z$. Координаты линейно зависят от вектора и наоборот, поэтому по утверждению [-@prop:lec13:mixed-props] $f$ линейна по каждому столбцу и меняет знак при перестановке двух столбцов. По теореме [-@thm:lec05:multilinear] $f(X) = \det X \cdot f(E)$, а $f(E) = \langle \vec e_1, \vec e_2, \vec e_3 \rangle$: столбцы $E$ — координаты базисных векторов.
:::

Множитель $\langle \vec e_1, \vec e_2, \vec e_3 \rangle$ не равен нулю (базисные векторы некомпланарны), поэтому критерий компланарности «определитель координат равен нулю» верен в любом базисе — это следствие [-@cor:lec12:coplanar-det]. А объем по координатам в произвольном базисе можно найти, только зная объем $|\langle \vec e_1, \vec e_2, \vec e_3 \rangle|$ параллелепипеда на базисных векторах. В правом ортонормированном базисе этот параллелепипед — единичный куб, $\langle \vec i, \vec j, \vec k \rangle = ([\vec i, \vec j], \vec k) = 1$, и [-@eq:lec13:mixed-any] превращается в [-@eq:lec13:mixed-coords].

::: {.example #ex:lec13:any-basis}
В правом ортонормированном базисе заданы $\vec e_1 = \vec i$, $\vec e_2 = \vec i + \vec j$, $\vec e_3 = \vec j + 2\vec k$. Найдем $\langle \vec a, \vec b, \vec c \rangle$ для $\vec a = \vec e_1 + \vec e_2$, $\vec b = \vec e_2 + \vec e_3$, $\vec c = \vec e_1 + \vec e_3$.

$\langle \vec e_1, \vec e_2, \vec e_3 \rangle = \begin{vmatrix} 1 & 0 & 0 \\ 1 & 1 & 0 \\ 0 & 1 & 2 \end{vmatrix} = 2$ по [-@eq:lec13:mixed-coords]. Координаты в базисе $\vec e_1, \vec e_2, \vec e_3$: $a = (1, 1, 0)^T$, $b = (0, 1, 1)^T$, $c = (1, 0, 1)^T$, и $\det(a \; b \; c) = \begin{vmatrix} 1 & 0 & 1 \\ 1 & 1 & 0 \\ 0 & 1 & 1 \end{vmatrix} = 1 + 1 = 2$. По [-@eq:lec13:mixed-any] ответ $2 \cdot 2 = 4$. Проверка в базисе $\vec i, \vec j, \vec k$: $\vec a = (2, 1, 0)$, $\vec b = (1, 2, 2)$, $\vec c = (1, 1, 2)$, и $\begin{vmatrix} 2 & 1 & 0 \\ 1 & 2 & 2 \\ 1 & 1 & 2 \end{vmatrix} = 2 \cdot 2 - 1 \cdot 0 + 0 = 4$.
:::

## Декартова система координат {#sec:lec13:cartesian}

Векторы свободны: их можно откладывать от любой точки. Чтобы задавать числами *точки*, нужна еще одна точка отсчета.

::: {.definition #def:lec13:cartesian title="декартова система координат"}
*Декартовой (аффинной) системой координат* в пространстве называется пара из точки $O$ (*начала координат*) и базиса $\vec e_1, \vec e_2, \vec e_3$. Если базис ортонормированный, система называется *прямоугольной декартовой* (ПДСК); прямые через $O$ вдоль $\vec i, \vec j, \vec k$ — оси абсцисс, ординат и аппликат. *Радиус-вектором* точки $M$ называется вектор $\vec r_M = \overrightarrow{OM}$, а *координатами точки* $M$ — координаты её радиус-вектора; пишут $M(x, y, z)$.
:::

Вектор с началом $A$ и концом $B$ равен $\overrightarrow{AB} = \overrightarrow{OB} - \overrightarrow{OA} = \vec r_B - \vec r_A$, поэтому его координаты — разности координат конца и начала: для $A(x_A, y_A, z_A)$ и $B(x_B, y_B, z_B)$
$$\overrightarrow{AB} = (x_B - x_A, \; y_B - y_A, \; z_B - z_A).$$
В ПДСК отсюда расстояние $|AB| = \sqrt{(x_B - x_A)^2 + (y_B - y_A)^2 + (z_B - z_A)^2}$ (следствие [-@cor:lec12:onb]).

::: {.remark #rem:lec13:point-vs-vector tag="подводный камень"}
Точка и вектор с одинаковыми координатами — разные объекты. Координаты вектора не зависят от выбора начала $O$, координаты точки — зависят: перенос начала в точку $O'$ меняет координаты всех точек на одну и ту же поправку $-\overrightarrow{OO'}$, а координаты векторов $\overrightarrow{AB}$ остаются прежними. Поэтому «сумма точек» $A + B$ смысла не имеет, а разность $B - A$ — это вектор $\overrightarrow{AB}$. Исключение — комбинации точек с суммой коэффициентов $1$, как в формуле [-@eq:lec13:division] ниже: от выбора начала они не зависят.
:::

::: {.definition #def:lec13:division title="деление отрезка в отношении"}
Пусть $M_1 \ne M_2$ и $p, q > 0$. Точка $M$ *делит отрезок* $M_1 M_2$ *в отношении* $p : q$ (считая от $M_1$), если $M$ лежит на отрезке $M_1 M_2$ и $|M_1 M| : |M M_2| = p : q$.
:::

::: {.proposition #prop:lec13:division title="радиус-вектор точки, делящей отрезок"}
Точка $M$ делит отрезок $M_1 M_2$ ($M_1 \ne M_2$) в отношении $p : q$ ($p, q > 0$) тогда и только тогда, когда её радиус-вектор равен
$$\vec r_M = \frac{q \, \vec r_1 + p \, \vec r_2}{p + q},$$ {#eq:lec13:division}
где $\vec r_1$, $\vec r_2$ — радиус-векторы $M_1$, $M_2$. В координатах — то же для каждой координаты; в частности, середина отрезка имеет координаты $\frac{x_1 + x_2}{2}, \frac{y_1 + y_2}{2}, \frac{z_1 + z_2}{2}$.
:::

::: proof
Внутренняя точка $M$ отрезка $M_1 M_2$ задается условием $\overrightarrow{M_1 M} = t \, \overrightarrow{M_1 M_2}$ при $t \in (0, 1)$; тогда $\overrightarrow{M M_2} = (1 - t)\overrightarrow{M_1 M_2}$ и $|M_1 M| : |M M_2| = t : (1 - t)$. Равенство $t : (1 - t) = p : q$ равносильно $t = \frac{p}{p + q}$ (при $p, q > 0$ действительно $0 < t < 1$), то есть $q \, \overrightarrow{M_1 M} = p \, \overrightarrow{M M_2}$. Подставим $\overrightarrow{M_1 M} = \vec r_M - \vec r_1$ и $\overrightarrow{M M_2} = \vec r_2 - \vec r_M$: $q \vec r_M - q \vec r_1 = p \vec r_2 - p \vec r_M$, откуда $(p + q) \vec r_M = q \vec r_1 + p \vec r_2$ и, так как $p + q > 0$, получаем [-@eq:lec13:division].

Обратно, из [-@eq:lec13:division] следует
$$\vec r_M - \vec r_1 = \frac{p}{p + q}(\vec r_2 - \vec r_1).$$
Значит, $M$ лежит внутри отрезка при $t = \frac{p}{p + q} \in (0, 1)$ и делит его в отношении $t : (1 - t) = p : q$.
:::

```{.tikz #fig:lec13:division caption="Точка $M$ делит отрезок $M_1 M_2$ в отношении $p : q = 2 : 1$; её радиус-вектор $\\vec r_M = \\frac{1 \\cdot \\vec r_1 + 2 \\vec r_2}{3}$ — ближе к $\\vec r_2$, потому что $M$ ближе к $M_2$"}
\begin{tikzpicture}[scale=1.2]
  \coordinate (O) at (0,0);
  \coordinate (M1) at (0.6,2.2);
  \coordinate (M2) at (4.2,0.7);
  \coordinate (M) at (3.0,1.2);
  \draw[thick] (M1) -- (M2);
  \draw[very thick, nbblue, -{Stealth}] (O) -- (M1) node[midway, left] {$\vec r_1$};
  \draw[very thick, nbblue, -{Stealth}] (O) -- (M2) node[midway, below] {$\vec r_2$};
  \draw[very thick, nbred, -{Stealth}] (O) -- (M) node[pos=0.6, above left] {$\vec r_M$};
  \node[dot] at (M1) {};
  \node[dot] at (M2) {};
  \node[dot, nbred] at (M) {};
  \node[above] at (M1) {$M_1$};
  \node[right] at (M2) {$M_2$};
  \node[above, nbred] at (2.95,1.3) {$M$};
  \node[below left] at (O) {$O$};
  \node at (1.95,2.0) {$p = 2$};
  \node at (3.85,1.25) {$q = 1$};
\end{tikzpicture}
```

Пример: *центр тяжести треугольника* — точка пересечения медиан — делит каждую медиану в отношении $2 : 1$ от вершины. Середина $K$ стороны $BC$ имеет радиус-вектор $\frac{\vec r_B + \vec r_C}{2}$, и по [-@eq:lec13:division] с $p = 2$, $q = 1$
$$\vec r_G = \frac{1 \cdot \vec r_A + 2 \cdot \frac{\vec r_B + \vec r_C}{2}}{3} = \frac{\vec r_A + \vec r_B + \vec r_C}{3}.$$
Выражение симметрично относительно вершин: та же точка получается на любой медиане, и это доказывает, что три медианы пересекаются в одной точке.

::: {.remark #rem:lec13:ratio-corner tag="корнер-кейс"}
Формулу [-@eq:lec13:division] часто пишут через $\lambda = \frac{p}{q}$: $\vec r_M = \frac{\vec r_1 + \lambda \vec r_2}{1 + \lambda}$, где $\overrightarrow{M_1 M} = \lambda \overrightarrow{M M_2}$. При $\lambda > 0$ точка внутри отрезка; при $\lambda < 0$, $\lambda \ne -1$ — на прямой $M_1 M_2$ вне отрезка («внешнее деление»); при $\lambda = 0$ это $M_1$. Значение $\lambda = -1$ невозможно: равенство $\overrightarrow{M_1 M} = -\overrightarrow{M M_2}$ означает $\overrightarrow{M_1 M_2} = \vec 0$, а для различных $M_1 \ne M_2$ это неверно; в формуле знаменатель обращается в нуль. Сама точка $M_2$ формулой не задается ни при каком $\lambda$ — ей отвечает «$\lambda = \infty$».
:::

В следующей лекции декартова система координат превратит плоскости и прямые в уравнения: точка $M(x, y, z)$ лежит на плоскости, если вектор из фиксированной точки плоскости в $M$ перпендикулярен нормали — это одно линейное уравнение на $x, y, z$; а вопросы о взаимном расположении сведутся к рангам и векторным и смешанным произведениям.

# Практика

Во всех задачах, кроме специально оговоренных, координаты даны в правой прямоугольной декартовой системе координат.

::: {.problem #prob:lec13:triangle-area}
Дан треугольник с вершинами $A(1, 0, 1)$, $B(2, 1, 3)$, $C(0, 2, 1)$.

- (а) Найди его площадь.
- (б) Найди длину его высоты, опущенную из вершины $C$.
:::

::: solution
(а) $\overrightarrow{AB} = (1, 1, 2)$, $\overrightarrow{AC} = (-1, 2, 0)$. По [-@eq:lec13:cross-coords]
$$[\overrightarrow{AB}, \overrightarrow{AC}] = (1 \cdot 0 - 2 \cdot 2, \; 2 \cdot (-1) - 1 \cdot 0, \; 1 \cdot 2 - 1 \cdot (-1)) = (-4, -2, 3).$$
Проверка: $(-4, -2, 3) \cdot (1, 1, 2) = 0$, $(-4, -2, 3) \cdot (-1, 2, 0) = 0$. Площадь $S = \frac12 \sqrt{16 + 4 + 9} = \frac{\sqrt{29}}{2}$ (утверждение [-@prop:lec13:collinear]).

(б) *Ключ:* высоту находим из той же площади: $S = \frac12 |AB| \cdot h_C$, $|AB| = \sqrt{1 + 1 + 4} = \sqrt6$, $h_C = \frac{2S}{|AB|} = \frac{\sqrt{29}}{\sqrt6}$.

*Ответ:*

- (а) $S = \frac{\sqrt{29}}{2}$;
- (б) $h_C = \sqrt{\frac{29}{6}}$.
:::

::: {.problem #prob:lec13:tetra}
Для точек из задачи [-@prob:lec13:triangle-area] и $D(1, 1, 4)$:

- (а) Найди объем тетраэдра $ABCD$.
- (б) Найди высоту, опущенную из вершины $D$ на грань $ABC$.
- (в) Определи ориентацию тройки $\overrightarrow{AB}, \overrightarrow{AC}, \overrightarrow{AD}$.
:::

::: solution
$\overrightarrow{AD} = (0, 1, 3)$. По теореме [-@thm:lec13:mixed-coords]
$$\langle \overrightarrow{AB}, \overrightarrow{AC}, \overrightarrow{AD} \rangle = \begin{vmatrix} 1 & 1 & 2 \\ -1 & 2 & 0 \\ 0 & 1 & 3 \end{vmatrix} = 1 \cdot 6 - 1 \cdot (-3) + 2 \cdot (-1) = 7.$$
Проверка через задачу [-@prob:lec13:triangle-area]: $\big((-4, -2, 3), (0, 1, 3)\big) = -2 + 9 = 7$.

(а) Объем тетраэдра $\frac16 \cdot 7 = \frac76$.

(б) *Ключ:* высоту дает формула объема пирамиды $V = \frac13 S_{ABC} \, h_D$: $h_D = \frac{3V}{S_{ABC}} = \frac{7/2}{\sqrt{29}/2} = \frac{7}{\sqrt{29}}$.

(в) Произведение положительно — тройка правая (следствие [-@cor:lec13:coplanar]).

*Ответ:*

- (а) $V = \frac76$;
- (б) $h_D = \frac{7}{\sqrt{29}}$;
- (в) тройка правая.
:::

::: {.problem #prob:lec13:coplanar-param}
Даны векторы $\vec a = (1, 2, \lambda)$, $\vec b = (0, 1, 1)$, $\vec c = (2, \lambda, 1)$.

- (а) При каком $\lambda$ они компланарны?
- (б) При каких $\lambda$ тройка $\vec a, \vec b, \vec c$ правая?
:::

::: solution
$\langle \vec a, \vec b, \vec c \rangle = \begin{vmatrix} 1 & 2 & \lambda \\ 0 & 1 & 1 \\ 2 & \lambda & 1 \end{vmatrix} = 1 \cdot (1 - \lambda) - 2 \cdot (0 - 2) + \lambda \cdot (0 - 2) = 5 - 3\lambda$ (разложение по первой строке).

(а) По следствию [-@cor:lec13:coplanar] векторы компланарны при $5 - 3\lambda = 0$. Проверка при $\lambda = \frac53$: $2\vec a - \frac73 \vec b = \left(2, \; 4 - \frac73, \; \frac{10}{3} - \frac73\right) = \left(2, \frac53, 1\right) = \vec c$ — векторы действительно зависимы.

(б) *Ключ:* ориентация — знак того же определителя: тройка правая при $5 - 3\lambda > 0$, левая при $\lambda > \frac53$.

*Ответ:*

- (а) $\lambda = \frac53$;
- (б) $\lambda < \frac53$.
:::

::: {.problem #prob:lec13:cross-algebra}
Известно, что $|\vec a| = 3$, $|\vec b| = 4$, $(\vec a, \vec b) = 6$. Найди $|[2\vec a - \vec b, \vec a + 3\vec b]|$.
:::

::: solution
*Ключ:* раскрываем по линейности, следя за порядком: $[2\vec a - \vec b, \vec a + 3\vec b] = 2[\vec a, \vec a] + 6[\vec a, \vec b] - [\vec b, \vec a] - 3[\vec b, \vec b] = 6[\vec a, \vec b] + [\vec a, \vec b] = 7[\vec a, \vec b]$ (теорема [-@thm:lec13:cross-props]). Угол: $\cos \varphi = \frac{6}{3 \cdot 4} = \frac12$, $\sin \varphi = \frac{\sqrt3}{2}$, $|[\vec a, \vec b]| = 3 \cdot 4 \cdot \frac{\sqrt3}{2} = 6\sqrt3$. Ответ $7 \cdot 6\sqrt3 = 42\sqrt3$.

*Ответ:* $42\sqrt3$.
:::

::: {.problem #prob:lec13:double-cross}
Докажи тождество $[\vec a, [\vec b, \vec c]] = \vec b \, (\vec a, \vec c) - \vec c \, (\vec a, \vec b)$ (формула двойного векторного произведения).
:::

::: solution
*Ключ:* обе части — векторы, определенные без координат, поэтому достаточно сравнить их координаты в одном правом ортонормированном базисе. По [-@eq:lec13:cross-coords] $[\vec b, \vec c] = (b_2 c_3 - b_3 c_2, \; b_3 c_1 - b_1 c_3, \; b_1 c_2 - b_2 c_1)$, и первая координата левой части
$$a_2 (b_1 c_2 - b_2 c_1) - a_3 (b_3 c_1 - b_1 c_3) = b_1 (a_2 c_2 + a_3 c_3) - c_1 (a_2 b_2 + a_3 b_3).$$
Прибавим и вычтем $a_1 b_1 c_1$: получится $b_1 (a_1 c_1 + a_2 c_2 + a_3 c_3) - c_1 (a_1 b_1 + a_2 b_2 + a_3 b_3) = b_1 (\vec a, \vec c) - c_1 (\vec a, \vec b)$ — первая координата правой части. Формула [-@eq:lec13:cross-coords] не меняется при циклической замене индексов $1 \to 2 \to 3 \to 1$, поэтому вторая и третья координаты сравниваются той же выкладкой со сдвинутыми индексами.

Проверка на базисных векторах: $[\vec i, [\vec i, \vec j]] = [\vec i, \vec k] = -\vec j$ (замечание [-@rem:lec13:not-associative]), а правая часть равна $\vec i \, (\vec i, \vec j) - \vec j \, (\vec i, \vec i) = -\vec j$.
:::

::: {.problem #prob:lec13:cross-equation}
Пусть $\vec a \ne \vec 0$.

- (а) При каком условии на $\vec b$ уравнение $[\vec a, \vec x] = \vec b$ имеет решение? Найди все его решения.
- (б) Реши уравнение при $\vec a = (1, 1, 0)$, $\vec b = (1, -1, 2)$.
:::

::: solution
(а) *Необходимость.* Вектор $[\vec a, \vec x]$ перпендикулярен $\vec a$ (определение [-@def:lec13:cross]), поэтому решение возможно только при $(\vec a, \vec b) = 0$.

*Достаточность.* *Ключ:* решение ищем в виде $\vec x_0 = \mu [\vec b, \vec a]$. По тождеству из задачи [-@prob:lec13:double-cross] $[\vec a, [\vec b, \vec a]] = \vec b \, (\vec a, \vec a) - \vec a \, (\vec a, \vec b) = |\vec a|^2 \vec b$, так как $(\vec a, \vec b) = 0$. Значит, $\vec x_0 = \frac{[\vec b, \vec a]}{|\vec a|^2}$ — решение.

*Все решения.* Если $\vec x$ — решение, то по линейности $[\vec a, \vec x - \vec x_0] = \vec b - \vec b = \vec 0$, и $\vec x - \vec x_0$ коллинеарен $\vec a$ (утверждение [-@prop:lec13:collinear]), то есть $\vec x - \vec x_0 = t \vec a$ (утверждение [-@prop:lec12:dependence-geometry], $\vec a \ne \vec 0$). Обратно, $[\vec a, \vec x_0 + t \vec a] = \vec b + t [\vec a, \vec a] = \vec b$. Решения заполняют прямую, параллельную $\vec a$, — так же устроено общее решение неоднородной СЛАУ (теорема [-@thm:lec10:nonhomogeneous]): частное решение плюс решения уравнения $[\vec a, \vec x] = \vec 0$.

(б) $(\vec a, \vec b) = 1 - 1 + 0 = 0$, решение есть. По [-@eq:lec13:cross-coords] $[\vec b, \vec a] = \big((-1) \cdot 0 - 2 \cdot 1, \; 2 \cdot 1 - 1 \cdot 0, \; 1 \cdot 1 - (-1) \cdot 1\big) = (-2, 2, 2)$, $|\vec a|^2 = 2$, $\vec x_0 = (-1, 1, 1)$. Проверка: $[\vec a, \vec x_0] = (1 \cdot 1 - 0 \cdot 1, \; 0 \cdot (-1) - 1 \cdot 1, \; 1 \cdot 1 - 1 \cdot (-1)) = (1, -1, 2) = \vec b$.

*Ответ:*

- (а) решение есть тогда и только тогда, когда $(\vec a, \vec b) = 0$; тогда $\vec x = \dfrac{[\vec b, \vec a]}{|\vec a|^2} + t \vec a$, $t \in \R$;
- (б) $\vec x = (-1 + t, \; 1 + t, \; 1)$, $t \in \R$.
:::

::: {.problem #prob:lec13:any-basis}
Базис $\vec e_1, \vec e_2, \vec e_3$ таков, что объем параллелепипеда на нём равен $5$, и тройка $\vec e_1, \vec e_2, \vec e_3$ левая. Векторы заданы координатами в этом базисе: $\vec a = (1, 0, 2)$, $\vec b = (2, 1, 0)$, $\vec c = (0, 1, 1)$. Найди объем параллелепипеда на $\vec a, \vec b, \vec c$ и ориентацию этой тройки.
:::

::: solution
По следствию [-@cor:lec13:coplanar] $\langle \vec e_1, \vec e_2, \vec e_3 \rangle = -5$ (левая тройка, объем $5$). *Ключ:* по [-@eq:lec13:mixed-any] координаты дают только определитель, а масштаб и знак вносит базис:
$$\det(a \; b \; c) = \begin{vmatrix} 1 & 2 & 0 \\ 0 & 1 & 1 \\ 2 & 0 & 1 \end{vmatrix} = 1 \cdot (1 - 0) - 2 \cdot (0 - 2) + 0 = 5, \qquad \langle \vec a, \vec b, \vec c \rangle = 5 \cdot (-5) = -25.$$
Объем $|-25| = 25$, знак минус — тройка левая. Считать объем как $|\det| = 5$, «как в ортонормированном базисе», — ошибка в $5$ раз.

*Ответ:* Объем $25$; тройка левая.
:::

::: {.problem #prob:lec13:division}
Даны $A(1, -2, 3)$ и $B(4, 1, 0)$.

- (а) Найди точку $M$, делящую отрезок $AB$ в отношении $2 : 1$ от $A$.
- (б) Найди точку $C$, для которой $B$ — середина отрезка $AC$.
:::

::: solution
(а) По [-@eq:lec13:division] с $p = 2$, $q = 1$: $\vec r_M = \frac{1 \cdot \vec r_A + 2 \vec r_B}{3} = \left(\frac{1 + 8}{3}, \frac{-2 + 2}{3}, \frac{3 + 0}{3}\right) = (3, 0, 1)$. Проверка: $\overrightarrow{AM} = (2, 2, -2)$, $\overrightarrow{MB} = (1, 1, -1)$, $\overrightarrow{AM} = 2 \overrightarrow{MB}$.

(б) *Ключ:* здесь неизвестен конец отрезка; из $\vec r_B = \frac{\vec r_A + \vec r_C}{2}$ выражаем $\vec r_C = 2\vec r_B - \vec r_A = (8 - 1, 2 + 2, 0 - 3) = (7, 4, -3)$.

*Ответ:*

- (а) $M(3, 0, 1)$;
- (б) $C(7, 4, -3)$.
:::

# Итоги

- Ориентация различает две стороны плоскости: тройка некомпланарных векторов правая или левая, циклическая перестановка ориентацию сохраняет, перестановка двух векторов или смена знака одного — меняет.
- Векторное произведение $[\vec a, \vec b]$ — вектор, перпендикулярный $\vec a$ и $\vec b$, длиной в площадь параллелограмма на них, а для неколлинеарных $\vec a$ и $\vec b$ дополняющий их до правой тройки; оно обнуляется ровно на коллинеарных векторах.
- Смешанное произведение $\langle \vec a, \vec b, \vec c \rangle = ([\vec a, \vec b], \vec c)$ — объем параллелепипеда со знаком ориентации; поэтому оно не меняется при циклической перестановке, меняет знак при транспозиции, равно нулю ровно на компланарных тройках, а объем тетраэдра — его шестая часть по модулю.
- Векторное произведение антикоммутативно и линейно, но не ассоциативно; линейность выводится из геометрического смысла смешанного произведения.
- В правом ортонормированном базисе $[\vec a, \vec b]$ — «определитель» с $\vec i, \vec j, \vec k$ в первой строке, а $\langle \vec a, \vec b, \vec c \rangle$ — определитель из координат; в произвольном базисе определитель из координат умножается на $\langle \vec e_1, \vec e_2, \vec e_3 \rangle$.
- Декартова система координат — начало и базис; координаты вектора $\overrightarrow{AB}$ — разности координат конца и начала, точка, делящая отрезок в отношении $p : q$, имеет радиус-вектор $\frac{q \vec r_1 + p \vec r_2}{p + q}$.
