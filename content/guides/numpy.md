---
id: numpy
title: NumPy 数组、视图与广播
module: numpy
tracks: [data]
priority: P0
order: 2
read_minutes: 3
tags: [NumPy]
summary: 用形状、步长和数据类型判断数组运算如何访问内存，哪些结果可能悄悄算错。
recall_prompts:
  - label: 内存
    prompt: 如何验证两个数组是否共享内存？
  - label: 广播
    prompt: 为什么逐行去均值时要特别留意方阵？
---

## 布局与类型

`shape` 描述每一维的长度，`strides` 描述沿各维前进一个位置需要跨过的字节数。转置通常可以通过改变形状和步长实现。判断整数乘法会不会溢出，要看执行乘法时的类型。若计算结果已经溢出，事后转成更宽的类型也无法还原原值。

## 视图与副本

基本切片通常与原数组共享内存，整数数组索引和布尔索引读取得到副本。可以直接验证。

```python
import numpy as np

a = np.arange(6)
assert np.shares_memory(a, a[::2])
assert not np.shares_memory(a, a[[0, 2, 4]])
```

`flatten()` 返回副本，`ravel()` 在布局允许时返回视图。若索引有重复，要求每次写入都参与累加，可使用 `np.add.at`。

## 广播与归约

从末维向前对齐形状。对应维度相等或其中一个为 1 时可以广播，缺失的前导维按 1 处理。

```python
x = np.array([[1., 3.], [4., 8.]])
centered = x - x.mean(axis=1, keepdims=True)
assert np.allclose(centered.mean(axis=1), 0)
```

保留维度后，行均值的形状是 `(2, 1)`。省掉 `keepdims=True` 后形状变成 `(2,)`，减法按末维对齐。方阵仍然能算出结果，却把行均值减到了各列上。

## 向量化与临时数组

`np.where(mask, a / b, 0)` 会先计算除法。若要跳过分母为零的位置，可以先将输出初始化为零，再用 `np.divide(a, b, out=out, where=b != 0)`。输出数组需要兼容结果形状和类型，掩码为假的位置会保留初始化的值。
