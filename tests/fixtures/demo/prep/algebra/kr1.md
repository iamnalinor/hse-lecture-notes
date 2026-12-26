---
course: algebra
title: "Подготовка к КР-1: Алгебра"
event: { semester: 1, work: КР-1 }
archived: true
---

# О контрольной

Восемь вопросов за два часа: определения, доказательство и задачи. Ниже темы в порядке билета.

# Задачи

## 1. Умножение матриц {#sec:kr1:product}

::: {.theorem ref="thm:lec01:assoc"}
$(AB)C = A(BC)$.
:::

1. Проверить размеры: $AB$ определено, когда число столбцов $A$ равно числу строк $B$.
2. Считать поэлементно по формуле [-@eq:lec01:assoc].

::: {.remark #rem:kr1:order tag="подводный камень"}
Порядок множителей менять нельзя, см. @rem:lec01:noncomm.
:::

::: {.problem #prob:kr1:square}
Найдите $A^2$ для $A = \begin{pmatrix} 1 & 1 \\ 0 & 1 \end{pmatrix}$.
:::

::: solution
Перемножаем строки на столбцы. *Ключ:* правый верхний элемент $1 \cdot 1 + 1 \cdot 1 = 2$.

*Ответ:* $\begin{pmatrix} 1 & 2 \\ 0 & 1 \end{pmatrix}$.
:::

Еще задачи: [-@prob:lec01:product]; к теме «@sec:kr1:product» вернемся в @prob:kr1:square.

::: {.theorem ref="thm:lec01:assoc"}
:::

# Пробный вариант

1. Найдите $B^2$ для $B = \begin{pmatrix} 2 & 0 \\ 0 & 3 \end{pmatrix}$.

::: answers
1. $\begin{pmatrix} 4 & 0 \\ 0 & 9 \end{pmatrix}$.
:::
