# 《余烬堡垒 / Ember Bastion》彩蛋清单与成就系统设计规范

> **目标路径**：`docs/easter-eggs-achievements.md`（仓库 `dofy/ember-bastion`）
> **关联基准**：视觉材质、调色板、描边、移动端 safe-area 与触控交互规则完全继承 `docs/art-spec.md`（v1.1）。
> **原创边界**：使用本作世界设定、原创元素和自写短句。避免原作专名、原文、可辨识角色、标志性构图与电影镜头。下文含谜底，仅供开发和验收，勿随游戏构建发布。

---

## 1. 排期、计数语义与工程契约

### 1.1 分阶段落地排期
| 里程碑 | 落地范围 | 工程对接要点 |
|---|---|---|
| **M1、M2** | M1 交付首关战斗与触控验收，M2 完成塔系成长、英雄与法术 | 保留本规范中的稳定 ID，首关彩蛋随 M3 存档一起接入。 |
| **M3（第 1–6 关）** | 翠谷和霜脊两章、两位 Boss、12 个挑战，以及成就框架、本地存档、成就殿堂、非阻断解锁提示与首关彩蛋 | 支持事件去重、旧存档迁移、隐藏态、手柄与触控。按各关制作进度接入新版清单。 |
| **M4** | 全流程手柄、音效与设置适配 | 回归成就页和各关彩蛋的输入切换与音量设置。 |
| **M5a（第 7–9 关）** | 幽影林海、第 3 位 Boss 和本章挑战 | 更新对应彩蛋和成就覆盖记录。 |
| **M5b（第 10–12 关）** | 黑曜焦土、终章 Boss 瓦尔科恩、2 个隐藏关，补齐全部 24 个挑战与全部成就 | 验证全量覆盖、可达性、规则隔离、重试、存档恢复与四视口触控。 |

四章各三关，第 3、6、9、12 关各设一位 Boss。每张主线地图的英雄挑战限定塔种并采用单波精英，钢铁挑战限定塔种、仅 1 点生命且禁用全局技能。战斗逻辑与所有输入入口执行相同限制。

关卡稳定 ID 独立于展示序号，进度由关卡与模式共同索引。分别保存主线星级、两种挑战徽章、隐藏关解锁，成就与奖励按事件去重。隐藏关使用独立 ID，仅通过彩蛋条件解锁，检查依赖无环。

### 1.2 计数作用域与重试规则（供存档与自动验收严格执行）
为避免单局重开刷数或存档不一致，所有彩蛋与成就严格归入以下 3 种作用域（`scope`）与重试策略（`retryRule`）：

| `scope` 类型 | 含义 | 重试 / 中途退出 / 败北时的计数规则（`retryRule`） |
|---|---|---|
| **`once_ever`** | 永久一次性事件（发现某彩蛋、首次升 Lv4、击败某 Boss、通关某关等） | **触发瞬间即永久写入存档**（`easterEggsFound` / `unlocked`），后续重开关卡、失败或退出**不回滚**；单局内再次触发彩蛋仅重播动画（8s 冷却），不重复发放趣味金币或重复计数。 |
| **`cumulative`** | 跨局累计进度（累计击杀、累计民兵击杀、累计击落飞行、累计发现 N 个彩蛋、累计造过全部 8 种 Lv4 塔等） | **按事件实时累加写入存档**；重开本关或败北**保留已产生的累计进度**（防止玩家挫败感），但同一敌人死亡/同一座塔升级不可重复计两次（按实体实例 ID 去重）。 |
| **`per_run`** | 单局内条件（单次天火击杀 ≥8、单局四塔齐全、1 血通关、无漏怪 3 星、仅用弓箭通关、≤5 座塔通关、单局提前召满波次等） | **每次开始/重开（Restart）关卡时强制清零单局临时状态**；其中「通关类 `per_run`」仅在**胜利结算瞬间**校验并解锁，「局中瞬时类 `per_run`」（如单次天火击杀 ≥8、同场造齐 4 基础塔）在满足瞬间即可触发解锁并写入永久 `unlocked`。 |

---

## 2. 隐藏彩蛋清单

> **旧表待替换**。2.2 和第 3 节沿用首版条目以便核对和迁移。旧关卡名称、顺序、地形归属、编号、Boss 绑定、排期与成就条件均待重排。保留原 ID 供对照，禁止据此设定游戏或存档上限。

### 2.1 彩蛋通用交互与触控规则
- **热区与优先级**：每个彩蛋可点击热点命中盒 **≥ 44×44 CSS px**；优先级低于环形建造菜单、选中塔位与技能瞄准态（处于瞄准态或打开环盘时不误触发彩蛋）。
- **单指直达**：全部彩蛋均通过**单指点击 / 顺序点按**触发，零 Hover 依赖。
- **冷却与微奖**：触发后冷却 `8s` 可重复观看动画；个别彩蛋含趣味视觉金币（如 `E1-2` 溅出 `+10` 金币）**每局最多生效 1 次**，不影响平衡。
- **气泡样式**：圆角羊皮纸气泡（`#F7ECD4` 底、`2px #1E1714` 描边、`12px` 深棕粗字），停留 `2.6s` 自动淡出，自动向屏幕内侧偏移防止裁切。

### 2.2 旧版 8 关彩蛋注册表（待替换，排期以 1.1 为准）

| 稳定 ID（`eggId`） | 短码 | 所属关卡 | 地图位置 | 精确触发条件 | 计数与重试规则 | 表现与原创改写台词（零原著专名/原文） | 对应成就 ID | 排期 |
|---|---|---|---|---|---|---|---|---|
| **`egg.s1.windmill_meal`** | E1-1 | `stage-1` 风车哨所 | 左上草坡风车（M0 既有） | 非冷却期连续点击风车叶片区域 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记入发现列表，重开不回滚，单局 8s 冷却可重看 | 叶片高速狂转 2s，磨坊门弹开滚出三块金黄面包与白面粉云，围着蓝围裙的磨坊师探头喊「当心，今天的面包跑得比风快！」 | `ach.egg.morning_meal` + 计入 `ach.egg.first / ten / all` | M3 |
| **`egg.s1.waterfall_vault`** | E1-2 | `stage-1` 风车哨所 | 左上瀑布水帘（M0 既有） | 非冷却期连续点击瀑布水帘区域 **6 次**（间隔 ≤ 2.5s） | `once_ever`；首次发现永久记录；+10 趣味金币每局仅发放 1 次，重开本关可重新领取一次但不重复记入彩蛋总数 | 水幕向两侧分开 1.8s，一只系芦苇围巾的水獭把发光铜扣收进贝壳匣，溅出 10 枚闪光小金币。它眨眼说「洗亮一颗，抵十条鱼！」 | `ach.egg.waterfall_whisper` + 计入 `ach.egg.first / ten / all` | M3 |
| `egg.s1.fluffy_sheep` | E1-3 | `stage-1` 风车哨所 | 右下草坡栅栏旁绵羊 | 连续点击绵羊 **7 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 绵羊越鼓越大第 7 次「砰」炸成漫天白绒云，光溜溜脸红小羊逃进树林：「再戳就要剪秃啦！」 | 计入 `ach.egg.first / ten / all` | M3 |
| `egg.s2.bridge_warden` | E2-1 | `stage-2` 碧石古桥 | 中央古石桥桥头石碑 | 连续点击桥头石碑 **4 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 桥栏的翠铜齿轮咔哒转动，石兽鼻尖喷出一排水柱，检修牌翻出「今日洗桥，雨伞自备！」 | `ach.egg.bridge_warden` + 计入 `ach.egg.first / ten / all` | M3 随第 2 关 |
| `egg.s2.river_skillet` | E2-2 | `stage-2` 碧石古桥 | 桥下浅滩波光反光点 | 连续点击反光点 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 铁锅小船从芦苇中滑出，两只河虾用木勺划桨，锅底写着「今日不下锅，改下水！」 | 计入 `ach.egg.first / ten / all` | M3 随第 2 关 |
| `egg.s2.sleepy_oak` | E2-3 | `stage-2` 碧石古桥 | 右上角最粗壮古橡树 | 连续点击树干 **6 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 树皮缓缓睁开琥珀大眼打 2 秒慢哈欠并抖落金叶：「急……什么……我们……刚说完……早安……」 | `ach.egg.sleepy_oak` + 计入 `ach.egg.first / ten / all` | M3 随第 2 关 |
| `egg.s3.seven_beacons` | E3-1 | `stage-3` 白狼烽火台 | 背景雪脊 3 座小石烽火台 | 按**左 → 中 → 右**顺序依次点击 3 座石台（错序重置步数） | `once_ever`；触发即永久记录；单局内已点燃后保持微弱余烟 | 三座石台依次喷出彩色火星，在夜空连成七点狼爪星纹。山谷传来回声「白狼盖印，山路放行！」 | `ach.egg.seven_beacons` + 计入 `ach.egg.first / ten / all` | M3 随第 3 关 |
| `egg.s3.snow_recruit` | E3-2 | `stage-3` 白狼烽火台 | 冰湖岸边圆雪堆 | 连续点击雪堆 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 雪堆抖落积雪变成戴铁锅盔、持胡萝卜长矛的雪人哨兵挥手挑衅：「报告长官，冰雪步兵已就位！」 | 计入 `ach.egg.first / ten / all` | M3 随第 3 关 |
| `egg.s4.moon_door` | E4-1 | `stage-4` 冰穹断桥 | 左侧雪壁银蓝月纹石门 | 连续点击石门 **4 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 前 3 次月盘逐格旋转，第 4 次从小窗弹出一杯热可可，门牌亮起「寒夜特供，杯子请还！」 | `ach.egg.moon_door` + 计入 `ach.egg.first / ten / all` | M3 随第 4 关 |
| `egg.s4.snow_bowling` | E4-2 | `stage-4` 冰穹断桥 | 右上峭壁悬雪球 | 连续点击雪球 **4 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 雪球滚坡变大撞飞坡底木桩并响起保龄球全倒音效：「十瓶全中！」 | 计入 `ach.egg.first / ten / all` | M3 随第 4 关 |
| `egg.s4.tally_board` | E4-3 | `stage-4` 冰穹断桥 | 中路旁双刻痕木牌 | 本局同时建有弓箭系与兵营系，且两系本局累计击杀合计 **≥ 20** 后点击木牌 **1 次** | `per_run` 条件 + `once_ever` 记录；重开关卡时本局击杀前置条件清零，已解锁的发现记录保留 | 木牌翻出双列榛果计分盘，一只松鼠跳出来搬空两栏。「本场胜者，松果仓库！」 | `ach.egg.tally_board` + 计入 `ach.egg.first / ten / all` | M3 随第 4 关 |
| `egg.s5.glow_chime` | E5-1 | `stage-5` 星树遗迹 | 左下 4 朵荧光蘑菇 | 按**小 → 中 → 大 → 特大**顺序依次点击（错序重置） | `once_ever`；触发即永久记录 | 4 朵蘑菇依次亮起青碧涟漪奏四音竖琴和弦，惊起盘旋蓝色萤火虫：「森林听见了你的旋律。」 | 计入 `ach.egg.first / ten / all` | M3 随第 5 关 |
| `egg.s5.cloak_rock` | E5-2 | `stage-5` 星树遗迹 | 中右形似圆石的灰绿灌木 | 连续点击 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 苔藓石伸出六条陶土腿，挪到太阳底下晒背，留下一行小脚印。「别催，石头也要晾干呀！」 | 计入 `ach.egg.first / ten / all` | M3 随第 5 关 |
| `egg.s6.marsh_lights` | E6-1 | `stage-6` 腐沼秘径 | 沼泽水面 3 盏苍白幽火 | 依次点击 **3 盏幽火**使其全部熄灭 | `once_ever`；触发即永久记录 | 幽火熄灭后水下冒出吐彩虹泡泡的滑稽骷髅鱼脸：「别盯着水里看，下面只有打呼噜的鱼。」 | 计入 `ach.egg.first / ten / all` | M5 随第 6 关 |
| `egg.s6.tiny_spider` | E6-2 | `stage-6` 腐沼秘径 | 右侧古树垂下银白蛛丝 | 连续点击蛛丝 **4 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 大眼萌蜘蛛顺丝滑下被士兵盔甲反光吓得缩回树冠：「今天这份外卖太硬核了！」 | 计入 `ach.egg.first / ten / all` | M5 随第 6 关 |
| `egg.s7.walk_sign` | E7-1 | `stage-7` 熔炉关隘 | 黑曜铁门旁焦黑木牌 | 连续点击木牌 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 木牌变成一只冒烟的铁靴，每走一步就烙出一枚笑脸。「新鞋试走，鞋底保熟！」 | 计入 `ach.egg.first / ten / all` | M5 随第 7 关 |
| `egg.s7.lava_fish` | E7-2 | `stage-7` 熔炉关隘 | 岩浆池边烤鱼的背景小兵 | 连续点击烤鱼小兵 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 岩浆冒泡把烤鱼炸成黑炭，小兵摔棍抱头：「今天又只能啃硬干粮了！」 | 计入 `ach.egg.first / ten / all` | M5 随第 7 关 |
| `egg.s7.great_eagles` | E7-3 | `stage-7` 熔炉关隘 | 第 4 波起右上云层金色光缝 | 本局波次 `wave >= 4` 时点击右上云缝 **3 次**（间隔 ≤ 2.5s） | `per_run` 波次前置 + `once_ever` 记录；重开须再至第 4 波才可触发，已解锁记录永久保留 | 驮着邮袋的金鹰从云缝抖落一封焦边信，信上写着「加急件，请趁热拆！」 | `ach.egg.great_eagles` + 计入 `ach.egg.first / ten / all` | M5 随第 7 关 |
| `egg.s8.fiery_farewell` | E8-1 | `stage-8` 余烬王座 | 右上沸腾熔岩裂口边缘 | 连续点击熔岩裂口发光边 **6 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 熔岩里浮出三枚圣冠余烬，拼成金色冠叶，随后开出一簇火绒花。「王座歇业，花圃开张！」 | 计入 `ach.egg.first / ten / all` | M5 随第 8 关 |
| `egg.s8.sore_eye` | E8-2 | `stage-8` 余烬王座 | 王座旁圣冠熔炉的花瓣风门 | 连续点击风门 **8 次**（间隔 ≤ 2.5s） | `once_ever`；触发即永久记录 | 风门收拢成花苞，熔炉打个喷嚏，喷出一只炭灰小鸟，3 秒后风门重开。「灰尘太多，风箱请假！」 | 计入 `ach.egg.first / ten / all` | M5 随第 8 关 |

---

## 3. 成就系统旧表（待替换，原 36 项、4 大分类）

> 旧版 8 关、3 位 Boss、24 星及相应关卡绑定已失效。新条件应读取现行战役配置，并分别纳入挑战与隐藏关进度。

### 3.1 战斗类（`combat` · 10 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息 | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.combat.first_blood` | **初试锋芒** | `any` | 累计击杀敌人数 `>= 1` | `cumulative` / 重试保留 | 名称 + 「击杀第 1 名灰烬氏族敌人」 | 倾斜银剑 + 暖金星芒 |
| `ach.combat.kill_100` | **百人斩** | `any` | 累计击杀敌人数 `>= 100` | `cumulative` / 重试保留 | 名称 + 条件 + 进度条 `n/100` | 交叉双剑 + 铜环底 |
| `ach.combat.kill_1000` | **千军辟易** | `any` | 累计击杀敌人数 `>= 1000` | `cumulative` / 重试保留 | 名称 + 条件 + 进度条 `n/1000` | 鎏金大剑劈裂黑曜盾 |
| `ach.combat.four_towers` | **四艺兼修** | `any` | 单局内场上同时存在弓箭、兵营、法师、火炮 4 系塔（各 ≥ 1） | `per_run` 瞬时 / 重开清零状态，已解锁不回滚 | 名称 + 「单局内同时部署 4 种基础塔」 | 四色象限徽章（绿蓝紫橘） |
| `ach.combat.ember_rain_8` | **天火燎原** | `any` | 单次「余烬天火」技能造成的击杀数 `>= 8` | `per_run` 瞬时 / 每次施法独立计数 | 名称 + 「单次余烬天火击杀至少 8 名敌人」 | 拖尾炽红陨石 + 冲击环 |
| `ach.combat.militia_100` | **民兵铜墙** | `any` | 召唤民兵累计击杀敌人数 `>= 100` | `cumulative` / 重试保留 | 名称 + 条件 + 进度条 `n/100` | 蓝底金十字圆盾 + 双矛 |
| `ach.combat.anti_air_50` | **苍穹猎手** | `any` | 累计击杀带 `flying` 标签敌人 `>= 50` | `cumulative` / 重试保留 | 名称 + 条件 + 进度条 `n/50` | 翠绿箭矢穿透蝠翼剪影 |
| `ach.combat.one_hp_win` | **一线生机** | `any` | 胜利结算时 `lives === 1` | `per_run` 结算 / 重开清零 | 名称 + 「基地仅剩 1 点生命值赢得关卡」 | 裂纹红心迸发暖金光 |
| `ach.combat.early_waves` | **急不可耐** | `any` | 本局所有可提前波次均在倒计时结束前手动提前召唤并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「单局提前召唤全部可提前波次并获胜」 | 绯红骷髅蜡封 + 闪电纹 |
| `ach.combat.all_bosses` | **弑王之证** | `stage-2,6,8` | 累计击败 `boss_grulk`、`boss_velsara`、`boss_valkorn` 全部 3 位 | `cumulative`（按 Boss 集合去重）/ 重试保留 | 名称 + 条件 + 进度条 `n/3` | 断裂燃烧荆棘王冠 |

### 3.2 收集与彩蛋类（`collection` · 12 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息（隐藏保护谜底） | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.egg.first` | **好奇之心** | `any` | `easterEggsFound.length >= 1` | `cumulative` / 永久保留 | 名称 + 「触发任意 1 个地图隐藏互动彩蛋」 | 鎏金放大镜 + 火花 |
| `ach.egg.ten` | **秘境寻踪** | `campaign` | `easterEggsFound.length >= 10` | `cumulative` / 永久保留 | 名称 + 「累计发现 10 个不同的隐藏彩蛋」 + 进度条 `n/10` | 羊皮纸卷轴 + 3 红标 |
| `ach.egg.all` | **奥瑞利亚八卦王** | `campaign` | `easterEggsFound.length >= 20` | `cumulative` / 永久保留 | **`secret: true`**：标题显示 `???（隐藏成就）`，线索「奥瑞利亚的每片树叶与山岩都有故事」+ 进度 `n/20` | 满星金冠 + 紫金光环 |
| `ach.collection.bestiary` | **博物学者** | `campaign` | 图鉴中全部常规敌、Boss 与防御塔条目均已解锁 | `cumulative` / 永久保留 | 名称 + 条件 + 进度条 `n/total` | 红皮金扣魔典 |
| `ach.egg.morning_meal` | **再来一顿早茶** | `stage-1` | 触发 `egg.s1.windmill_meal` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「去《风车哨所》仔细看看那座磨坊」 | 金黄圆面包 + 麦穗 |
| `ach.egg.waterfall_whisper` | **水幕下的低语** | `stage-1` | 触发 `egg.s1.waterfall_vault` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《风车哨所》的水帘后面似乎藏着东西」 | 蓝波环绕发光铜扣 |
| `ach.egg.bridge_warden` | **古桥大扫除** | `stage-2` | 触发 `egg.s2.bridge_warden` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《碧石古桥》桥头石碑似在守望」 | 翠铜齿轮与喷泉拱桥 |
| `ach.egg.sleepy_oak` | **慢条斯理的古林** | `stage-2` | 触发 `egg.s2.sleepy_oak` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「礼貌敲敲《碧石古桥》最古老的那棵树」 | 琥珀双眸树皮徽记 |
| `ach.egg.seven_beacons` | **群峰传火** | `stage-3` | 触发 `egg.s3.seven_beacons` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《白狼烽火台》远山沉睡着几座冷石台」 | 三座雪峰燃起金焰 |
| `ach.egg.moon_door` | **月下热饮** | `stage-4` | 触发 `egg.s4.moon_door` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《冰穹断桥》岩壁有扇刻着月纹的石门」 | 银蓝拱门 + 发光新月 |
| `ach.egg.tally_board` | **松鼠裁判** | `stage-4` | 触发 `egg.s4.tally_board` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「在《冰穹断桥》让长弓与近战一较高下」 | 双列榛果计分盘 |
| `ach.egg.great_eagles` | **高温邮差** | `stage-7` | 触发 `egg.s7.great_eagles` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「在《熔炉关隘》战至中盘抬头望向云缝」 | 展翼金鹰 + 漂浮金羽 |

### 3.3 挑战类（`challenge` · 8 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息 | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.challenge.perfect_stage` | **滴水不漏** | `any` | 任意关卡胜利结算时 `leakedEnemies === 0`（获 3 星） | `per_run` 结算 / 重开清零 | 名称 + 「任意关卡无漏怪获 3 星通关」 | 三颗叠放无瑕金星 |
| `ach.challenge.greenvale_3star` | **翠谷守护神** | `stage-1,2` | 第 1–2 关历史最高星数均为 `3` | `cumulative`（取各关历史最高星）/ 重试不降星 | 名称 + 条件 + 进度条 `n/2` | 翡翠橡叶花环盾牌 |
| `ach.challenge.all_24_stars` | **奥瑞利亚荣光** | `campaign` | 全部 8 关历史最高星数合计 `=== 24` | `cumulative` / 重试不降星 | 名称 + 条件 + 进度条 `n/24` | 璀璨 24 星鎏金圣冠 |
| `ach.challenge.veteran_one` | **老兵试炼** | `any` | `difficulty === 'veteran'` 下赢得任意 1 关 | `per_run` 结算 / 重开清零 | 名称 + 「老兵难度通关任意 1 关」 | 银钢战盔 + 交叉划痕 |
| `ach.challenge.veteran_all` | **铁血统帅** | `campaign` | 全部 8 关均拥有 `veteran` 难度通关记录 | `cumulative`（按关去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/8` | 黑曜重盔 + 燃烧红缨 |
| `ach.challenge.only_archer` | **箭雨倾城** | `any` | 整局（含已出售塔历史）仅建造过 `archer` 系防御塔并获胜 | `per_run` 结算 / 重开清零（造过非弓箭塔再卖也算破戒） | 名称 + 「仅建造弓箭系塔通关任意关」 | 翡翠三箭齐发徽章 |
| `ach.challenge.steel_powder` | **钢铁堡垒** | `any` | 整局仅建造过 `barracks` 与 `artillery` 系塔（且两系各 ≥ 1）并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「仅用兵营与火炮通关任意关」 | 钴蓝盾牌叠加炽红炮弹 |
| `ach.challenge.max_5_towers` | **以少胜多** | `any` | 整局任一时刻场上存活塔数峰值 `<= 5` 并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「场上同时存在不超过 5 座塔通关」 | 极简五角星石阵徽标 |

### 3.4 成长类（`progression` · 6 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息 | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.prog.first_lv4` | **匠心初成** | `any` | 首次将任意塔升级至任意 Lv4 分支 | `once_ever` / 触发即永久保留 | 名称 + 「首次将防御塔升至 Lv4 专精分支」 | 金色铁砧 + 向上三尖箭 |
| `ach.prog.all_8_lv4` | **全系宗师** | `campaign` | 历史累计建造过全部 8 种 Lv4 专精分支塔 | `cumulative`（按分支 ID 去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/8` | 八角金轮 + 中心星核 |
| `ach.prog.hero_max` | **英雄历练** | `campaign` | 任意 1 位英雄等级达到 `Lv.10` | `once_ever` / 永久保留 | 名称 + 「任意一位英雄升至满级 Lv.10」 | 金色英雄圆环 + 皇冠 `10` |
| `ach.prog.all_heroes` | **三英聚首** | `campaign` | 3 位英雄（凯兰、艾拉莉雅、博瑞克）均至少出战并完成 1 关 | `cumulative`（按英雄去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/3` | 剑 / 月杖 / 战锤三器汇聚 |
| `ach.prog.upgrades_15` | **星盘满辉** | `campaign` | 天赋星盘当前已投入星星总数 `>= 15` | `once_ever` / 触发即永久保留（洗点不回滚） | 名称 + 条件 + 进度条 `n/15` | 旋转双层青金星盘 |
| `ach.prog.campaign_clear` | **余烬圣冠** | `stage-8` | 通关第 8 关《余烬王座》 | `once_ever` / 永久保留 | 名称 + 「击败烬蚀领主·瓦尔科恩，完成全部 8 关战役」 | 完整燃火余烬堡垒主盾徽 |

---

## 4. 成就界面、解锁提示弹窗与小屏触控 UI 规范

### 4.1 战场实时解锁提示（Unlock Toast）
> 绝不暂停游戏、绝不遮挡顶部左右 HUD 与建造热区；桌面与移动端始终水平居中直立显示。

```text
  桌面 1280×720（顶部居中，避开左右 HUD）          手机竖屏 390×844（贴顶栏下方安全区）
  ┌─────────────────────────────────────┐       ┌─────────────────────────────────┐
  │ [🏆] 成就解锁 · ACHIEVEMENT UNLOCKED │       │ [🏆] 隐藏彩蛋成就解锁            │
  │      再来一顿早茶 · 发现风车隐藏彩蛋   │       │      再来一顿早茶                │
  └─────────────────────────────────────┘       └─────────────────────────────────┘
```

- **位置与 Safe-Area**：
  - **桌面（`1280×720`）与平板（`768×1024`）**：水平居中，`top: max(12px, env(safe-area-inset-top))`，宽 `348px × 62px`。
  - **手机竖屏（`390×844`）**：宽度 `min(calc(100vw - 24px), 336px)`，位于顶部资源条正下方 `top: calc(max(10px, env(safe-area-inset-top)) + 52px)`，避免撞到顶栏资源条与刘海。
  - **手机横屏（`844×390`）**：紧凑高度 `50px`，宽 `300px`，居中 `top: max(8px, env(safe-area-inset-top))`（位于左上资源条与右上控制钮之间的中段空隙）。
- **材质与隐藏态区分**：
  - 普通成就：深核桃木底 `rgba(30,22,18,0.95)` + 外墨框 `2.5px #1E1714` + 暖金内边 `1.5px #E5A93B`。
  - 隐藏彩蛋成就：内边改为**秘法紫金脉冲边 `#B16CEB → #FFE787`**，标签文案为 `隐藏彩蛋成就解锁`。
- **动效、队列与触控关闭**：
  - `260ms` 弹性下弹进场 → 停留 `3200ms` → `220ms` 上滑淡出；多成就 FIFO 排队（间隔 `220ms`）。
  - 整张 Toast 卡片本身即 **≥ 44px 高的点击/向上轻扫关闭目标**，点击卡片立即收起；Toast 外部 `pointer-events: none`，绝不拦战场点击。

### 4.2 成就殿堂弹窗（Achievements Hall · M3）
- **入口**：世界地图底部战略栏第 4 枚徽章 **「🏆 成就殿堂 (`14/36`)」**，以及开始界面次按钮行。
- **材质**：古旧羊皮纸卷轴弹窗（`#F7ECD4 → #DFC795` + 深核桃木厚框 `4px #3A2618` + 金内线 + 铜铆钉），与 `docs/art-spec.md` 完全一致。
- **三态卡片设计**：
  1. **已解锁**：亮羊皮纸 `#FFF7E2` + 金边 `2px #D69B2E` + 彩色 32×32 徽章 + 右上翡翠 `✔` 与解锁日期。
  2. **未解锁（公开）**：旧纸暗底 `rgba(180,156,118,0.42)` + 灰石低饱和图标 + 清晰条件 + 底部 `6px` 进度条（`current / target`）。
  3. **未解锁（隐藏 `secret: true`）**：暗紫薄底 `rgba(74,52,92,0.14)` + 紫金问号蜡封章 + 标题 `???（隐藏彩蛋）` + 斜体关卡探索线索（绝不剧透触发步骤）。

### 4.3 成就殿堂的小屏与触控适配规范（M3 必检）
- **响应式容器尺寸与 Safe-Area**：
  - **桌面 `1280×720`**：居中弹窗 `min(92vw, 920px) × min(86vh, 620px)`，主体 **3 列** 卡片网格。
  - **平板 `768×1024`**：居中弹窗 `92vw × 84vh`，主体 **2 列** 卡片网格。
  - **手机竖屏 `390×844`**：底部抽屉/近全屏卷轴（宽 `100vw - 16px`，高 `calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px)`），主体 **1 列** 紧凑卡片列表；分类标签栏支持横向流畅滑动（`overflow-x: auto` + 隐藏滚动条）。
  - **手机横屏 `844×390`**：全宽安全区弹窗，顶栏压缩为单行 `48px`（标题 + 进度胶囊 + 横向标签 + 关闭钮并列），主体 **2 列** 网格以最大化可视卡片数。
- **触控与多输入交互**：
  - 关闭钮 `✕` 与所有 5 枚分类筛选标签最小命中盒均 **≥ 44×44 CSS px**。
  - 仅卡片列表容器允许纵向触控滚动（`-webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior: contain;`），底层游戏画布严禁穿透滚动。
  - 零 Hover 依赖：所有进度数值、线索与解锁日期直接外显于卡片内；键盘/手柄下支持方向键在分类标签与卡片间移动并高对比金框高亮，`Esc` / `B` 关闭弹窗。

### 4.4 M3 本地存档草案（旧示例待替换）

> 以下只示意成就计数。关卡与模式分离的存档设计见 1.1，示例 ID 和数量不构成实现约束。

```ts
export interface AchievementSaveV1 {
  version: 1;
  easterEggsFound: string[];            // 稳定 eggId 列表，如 ['egg.s1.windmill_meal']
  unlocked: Record<string, number>;     // achievementId -> unlockedAt (epoch ms)
  progress: Record<string, number>;     // achievementId -> 当前数值（如击杀总数）
  sets: {                               // 用于去重统计的集合型累计项
    bossesDefeated: string[];           // ['boss_grulk', 'boss_velsara', 'boss_valkorn']
    lv4BranchesBuilt: string[];         // ['archer_4a', ...]
    veteranStagesCleared: string[];     // ['stage-1', ...]
    heroesClearedWith: string[];        // ['hero_kaelen', 'hero_borrik', ...]
  };
}
```

---

## 5. 可直接复用的核心成就内联 SVG 图标集（`32×32`，厚墨 `#1E1714`）

### 1) 成就殿堂总奖杯（入口 & Toast 通用底徽）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M9 6H23V13C23 17.2 19.9 20.5 16 20.5C12.1 20.5 9 17.2 9 13V6Z" fill="#E5A93B" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M9 8H5.5C5.5 12.2 7 14.5 9.6 14.8M23 8H26.5C26.5 12.2 25 14.5 22.4 14.8" fill="none" stroke="#E5A93B" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M16 20.5V25M11 26.5H21" stroke="#1E1714" stroke-width="3" stroke-linecap="round"/>
  <path d="M11.5 26.5H20.5" stroke="#FFE787" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M16 9.5L17.2 12.1L20 12.4L17.9 14.3L18.5 17L16 15.6L13.5 17L14.1 14.3L12 12.4L14.8 12.1Z" fill="#FFF4B8"/>
</svg>
```

### 2) 战斗类代表徽章（交叉剑盾）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M16 4L26 8V16C26 22.2 21.5 26.5 16 28.5C10.5 26.5 6 22.2 6 16V8L16 4Z" fill="#C9382E" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M11 21L21 11M21 21L11 11" stroke="#FFE787" stroke-width="2.6" stroke-linecap="round"/>
</svg>
```

### 3) 隐藏彩蛋未解锁蜡封（问号紫金章）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <circle cx="16" cy="16" r="12.5" fill="#5D3A8A" stroke="#1E1714" stroke-width="2.5"/>
  <circle cx="16" cy="16" r="9.2" fill="none" stroke="#D5A6FF" stroke-width="1.4" stroke-dasharray="3 2.5"/>
  <path d="M12.8 12.5C12.8 10.6 14.2 9.4 16.1 9.4C18 9.4 19.3 10.6 19.3 12.3C19.3 13.8 18.2 14.5 17.1 15.2C16.3 15.7 16 16.2 16 17.4" fill="none" stroke="#FFE787" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="16" cy="21.5" r="1.6" fill="#FFE787"/>
</svg>
```

### 4) 彩蛋代表徽章：水幕下的铜扣（`ach.egg.waterfall_whisper`）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <circle cx="16" cy="16" r="12.5" fill="#2E7599" stroke="#1E1714" stroke-width="2.4"/>
  <rect x="9" y="11" width="14" height="13" rx="4" fill="#D88437" stroke="#1E1714" stroke-width="2"/>
  <path d="M13 17h1m4 0h1" stroke="#1E1714" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M13 17h6" stroke="#FFE787" stroke-width="1.1"/>
  <path d="M9 10.5C11 9.5 13 11.5 15 10.5M17 10.5C19 9.5 21 11.5 23 10.5" fill="none" stroke="#A8EDFF" stroke-width="1.8" stroke-linecap="round"/>
</svg>
```

### 5) 挑战类代表徽章：满星圣冠（`ach.challenge.all_24_stars`）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M5 22L7.5 10L13 15.5L16 8L19 15.5L24.5 10L27 22Z" fill="#E5A93B" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <rect x="6" y="22" width="20" height="4.5" rx="1.5" fill="#FFE787" stroke="#1E1714" stroke-width="2"/>
  <circle cx="16" cy="18" r="2" fill="#D93838"/>
</svg>
```

### 6) 成长类代表徽章：匠心铁砧（`ach.prog.first_lv4`）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M6 14H25L27 17H21L23 25H9L11 17H6V14Z" fill="#636875" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M16 5L20 10H17.5V13.5H14.5V10H12L16 5Z" fill="#FFE787" stroke="#1E1714" stroke-width="1.8" stroke-linejoin="round"/>
</svg>
```
