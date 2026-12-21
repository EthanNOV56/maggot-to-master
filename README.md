# maggot-to-master

一个在本机运行的单用户练习应用。用 YAML 定义题目和试卷，用 Markdown 写讲义，FastAPI 负责内容校验、组卷与评分，SQLite 保存答题进度。前端使用 React、TypeScript 和 Vite。

内置 **748 道练习题，分为 4 个方向、18 个模块**。

| 方向 | 模块 | 题数 |
| --- | --- | ---: |
| 编程语言与算法 | Python、C++ 与 Rust、算法与数据结构 | 207 |
| 数据工程 | NumPy、Pandas 与 Polars、SQL、数据存储 | 178 |
| 计算机系统 | 体系结构、操作系统、Linux 文件系统、网络 | 150 |
| 数学与机器学习 | 线性代数、概率论、统计推断、随机过程、时间序列、优化、机器学习 | 213 |

[题库](content/banks/) 含 501 道单选、209 道多选、29 道简答和 9 道编程题。可以按模块和章节练习，在模拟考场自定义组卷，或从 [Python 数值练习](content/exams/python.yaml) 和 [NumPy 数组自测](content/exams/numpy.yaml) 开始。

## 快速启动

后端需要 Python 3.12 或更高版本及 uv。在仓库根目录运行以下命令。

```bash
uv sync --locked
./start.sh
```

打开 [接口文档](http://127.0.0.1:8765/docs) 或 [健康检查](http://127.0.0.1:8765/api/health)。要使用网页，请先用 Node.js 24 和 pnpm 12 构建前端，再启动服务。

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm run build
cd ..
./start.sh
```

访问 [学习总览](http://127.0.0.1:8765/)，选择一个模块开始练习。做错的选择题会进入错题本，点击题目下的讲义链接可以查看相关小节。模拟考支持保存草稿和继续作答。

前端开发时可在后端运行期间另开终端，在 `frontend/` 中执行 `pnpm dev`。访问 [Vite 开发服务器](http://127.0.0.1:5173/)，它会把 `/api` 请求代理到本机的 8765 端口。

## 从代码看一次练习

| 环节 | 实现 |
| --- | --- |
| 加载题库 | [bank_loader.py](backend/app/bank_loader.py) 扫描配置，建立题目与讲义的双向索引，返回重复 ID 和缺失引用等警告。 |
| 校验数据 | [schemas.py](backend/app/schemas.py) 用 Pydantic 定义 API 与内容模型，按题型校验选项、评分点或用例。 |
| 处理请求 | [main.py](backend/app/main.py) 的 `create_app` 可注入内容目录和数据库路径，测试使用独立数据。 |
| 评分与组卷 | [shuffle_engine.py](backend/app/shuffle_engine.py) 支持固定蓝图和带种子的随机抽题，记录洗牌前后的选项映射。 |
| 保存进度 | [db.py](backend/app/db.py) 使用 SQLite WAL，保存作答记录、掌握度、讲义阅读状态和模考会话。 |
| 安排复习 | [academy.ts](frontend/src/utils/academy.ts) 根据课程交卷记录计算复测日期。首次满分后间隔 2 天、7 天复测。 |

## 扩展内容

1. 在 [tracks.yaml](content/tracks.yaml) 中定义轨道和模块。
2. 参考 [题库模板](content/banks/python.yaml) 新增 YAML。题目 ID 要全局唯一，`guide_refs` 可以指定讲义 ID 或 `讲义ID#小节`。像 `"NULL"` 这样的文本要加引号。
3. 参考 [讲义](content/guides/numpy.md) 和 [固定卷](content/exams/numpy.yaml) 关联题目。[课程卷](content/exams/python.yaml) 使用 `course_unit` 和 `guide_ref` 指定分组与阅读材料。
4. 在网页中选择“题库导入 & 热重载”，或调用 `POST /api/admin/reload` 并检查 `warnings`。导入接口只新建文件，修改已有内容时直接编辑文件再重载。

新导入的题库、讲义和试卷默认被 Git 忽略。随仓题库、示例文件及 `tracks.yaml` 已受版本控制。要将自己的内容和仓库完全分开，可复制整个 `content/` 到其他位置并设置 `PRACTICE_CONTENT_DIR`。切换题库时建议同时指定独立的 `PRACTICE_DB_PATH`，避免相同 ID 复用旧进度。

## 运行边界

- 默认监听 `127.0.0.1:8765`。应用没有账号或权限隔离，题目数据包含参考答案，管理接口会写入文件。请仅在可信本机使用。
- 进度默认写入 `data/progress.sqlite3`。数据库、笔记和构建产物无需加入版本控制。
- 代码执行和编译诊断默认关闭，编程题可用闪卡练习。仅对可信代码，可用 `PRACTICE_ENABLE_JUDGE=1 ./start.sh` 启用。**判题进程具有服务进程的本机权限，没有沙箱隔离。** 请勿接收不可信输入或将服务暴露到公网。

## 本地判题

[9 道编程题](content/banks/algorithms.yaml) 均提供三种语言的起始代码和参考解。按需安装要用的工具链，判题和编辑器诊断共用[同一套配置](backend/app/toolchains.py)。

| 语言 | 默认选择 | 指定可执行文件 |
| --- | --- | --- |
| Rust 2024 | 优先使用 rustup 已安装的 1.95.0，否则查找 `rustc`。要求 1.95.x，传入 `--edition=2024` | `PRACTICE_RUSTC` |
| Python 3.14 | 服务运行在 3.14 时复用其解释器，否则查找 `python3.14`。使用隔离模式 `-I` | `PRACTICE_PYTHON` |
| C++23 | 使用支持 `-std=c++23` 的 `g++` | `PRACTICE_CXX` |

已安装 uv 和 rustup 时，可以按以下方式准备 Python 和 Rust。C++ 编译器由系统提供。

```bash
uv sync --locked --python 3.14
rustup toolchain install 1.95.0 --profile minimal
PRACTICE_ENABLE_JUDGE=1 ./start.sh
```

首次使用时检查对应工具链。缺少可执行文件或 Python、Rust 版本不符时，判题会返回 `CE` 并提示所需版本，其他语言和普通练习仍可使用。

## 测试

```bash
uv run --locked pytest -q
node frontend/tests/academy.test.mjs
cd frontend && pnpm run build
```

测试使用临时数据库，覆盖内容引用、错题持久化、组卷、交卷评分和导入校验。判题测试只执行测试文件中的固定示例，覆盖三种语言的版本特性与编辑器诊断。缺少对应工具链时会跳过该语言的运行测试，可用 `pytest -q -rs` 查看原因。

## 许可

可任选 [MIT](LICENSE-MIT) 或 [Apache-2.0](LICENSE-APACHE) 许可使用本项目。
