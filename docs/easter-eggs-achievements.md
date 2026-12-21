# 《余烬堡垒 / Ember Bastion》彩蛋清单与成就系统设计规范

> **版本**：v2.1（对齐 12 关主线 + 每关英雄/钢铁挑战 + 2 个隐藏关 + 4 章节 Boss，28 彩蛋 / 41 成就）
> **目标路径**：`docs/easter-eggs-achievements.md`（仓库 `dofy/ember-bastion`）
> **关联基准**：视觉材质、调色板、描边、移动端 safe-area 与触控交互规则完全继承 `docs/art-spec.md`（v2.1）。
> **原创边界**：使用本作世界设定、原创元素和自写短句。避免原作专名、原文、可辨识角色、标志性构图与电影镜头。下文含谜底，仅供开发和验收，勿随游戏构建发布。

---

## 1. 排期、关卡编号、计数语义与工程契约

### 1.1 关卡重新编号与分阶段排期（废弃旧 8 关编号）
| 里程碑 | 关卡与 Boss 范围 | 彩蛋与成就落地范围 |
|---|---|---|
| **M1（第 1 关战斗闭环）** | `stage-01` 风车哨所 | 专注首关战斗闭环与四视口触控验收；首关彩蛋延至 M3 与存档/成就系统一并落地 |
| **M3（前两章 + 存档 + 挑战框架）** | `stage-01`–`stage-06`（翠谷古道 + 霜脊隘口）、前 2 Boss（`boss_grulk`、`boss_skarg`）、英雄/钢铁挑战框架及前 6 关挑战 | 实装**完整成就引擎 + 本地存档 + 成就殿堂 + 解锁 Toast**、第 1–6 关全部彩蛋（13 项，含首关优先示范 2 项 `egg.s01.windmill_meal` 与 `egg.s01.waterfall_vault`）及前 6 关挑战成就 |
| **M5a（第 3 章）** | `stage-07`–`stage-09`（幽影林海，含重新归属的 `stage-07 星树遗迹`）、第 3 Boss（`boss_velsara`） | 同步实装第 7–9 关彩蛋（6 项） |
| **M5b（第 4 章 + 隐藏关 + 剩余挑战）** | `stage-10`–`stage-12`（黑曜焦土）、终极 Boss（`boss_valkorn`）、**2 个隐藏关（`secret-01`、`secret-02`）**、第 7–12 关英雄/钢铁挑战 | 同步实装第 10–12 关彩蛋（7 项）、2 个隐藏关解锁逻辑与关内专属彩蛋（2 项）及全部 41 项成就闭环 |

### 1.2 两个隐藏关的彩蛋解锁规则（M5b · 严格无环可达，绝不依赖自身）
| 隐藏关稳定 ID | 关卡名 | 可达解锁条件（仅依赖主线 12 关彩蛋） | 世界地图表现与关卡特色 |
|---|---|---|---|
| **`secret-01`** | **遗忘地窖** `The Sunken Vault` | 累计触发 `egg.s01.waterfall_vault`（`stage-01`）**且** `egg.s05.moon_door`（`stage-05`） | 解锁瞬间在翠谷与霜脊交界山麓绽放紫金星环，浮现**秘法紫金旗**；地图为古矿火炬秘库，含额外金币矿车波次与关内彩蛋 `egg.sec01.sleeping_drake`。 |
| **`secret-02`** | **星陨浮岛** `Starfall Isle` | **主线 12 关（`stage-01..12`，共 26 个彩蛋）**中累计发现任意 **≥ 10 个** 彩蛋（与隐藏关内部彩蛋解耦，杜绝自依赖） | 解锁瞬间世界地图西南云海散开，浮现悬浮星岛与**秘法紫金旗**；地图为双路径星界碎岛（多飞行与暗影敌军），含关内彩蛋 `egg.sec02.constellation_owl`。 |

> **可达性与计数独立性核对**：
> 1. 隐藏关解锁仅依赖主线 12 关彩蛋（共 26 个），解锁两隐藏关后才可收集其内部 2 个彩蛋凑满 28 个达成 `ach.egg.all`，全程**零循环依赖**。
> 2. **主线星级与挑战徽章严格分开记账**：主线 12 关每关记 `campaignStars[stageId] ∈ 0..3`（满分 36 星）；英雄挑战按关独立记 `heroicBadges`（共 12 枚银蓝羽翼章），钢铁挑战按关独立记 `ironBadges`（共 12 枚暗铁金星章），互不覆盖或混算；隐藏关仅记录通关与难度，不计入主线 36 星及两类挑战总数。
> 3. 旧 8 关 → 新 12+2 关映射表与各关英雄/钢铁允许塔种明细统一见 `docs/art-spec.md` 第 8.2 节（主线稳定 ID `stage-01`–`stage-12`、隐藏关 `secret-01`/`secret-02`、四 Boss 为 `boss_grulk` @ `stage-03`、`boss_skarg` @ `stage-06`、`boss_velsara` @ `stage-09`、`boss_valkorn` @ `stage-12`）。

### 1.3 计数作用域与重试规则（供存档与自动验收严格执行）
| `scope` 类型 | 含义 | 重试 / 中途退出 / 败北时的计数规则（`retryRule`） |
|---|---|---|
| **`once_ever`** | 永久一次性事件（发现某彩蛋、首次升 Lv4、击败某 Boss、通关隐藏关等） | **触发瞬间即永久写入存档**，后续重开关卡、失败或退出**不回滚**；单局内再次触发彩蛋仅重播动画（8s 冷却），不重复计入彩蛋总数或重复发放微奖。 |
| **`cumulative`** | 跨局累计进度（累计击杀、民兵击杀、击落飞行、累计发现彩蛋、累计通关英雄/钢铁挑战数等） | **按事件/集合实时累加写入存档**；重开或败北保留已产生的累计进度，集合类指标按唯一 ID 去重（如 `bossId` / `stageId` / `lv4BranchId`）。 |
| **`per_run`** | 单局内条件（单次天火击杀 ≥8、单局四塔齐全、1 血通关、无漏怪 3 星、仅弓箭/兵炮通关、≤5 塔通关、英雄/钢铁挑战规则校验等） | **每次开始/重开（Restart）关卡时清零单局状态**；通关结算类仅在胜利结算瞬间校验并解锁，局中瞬时类满足瞬间即永久写入 `unlocked`。 |

---

## 2. 隐藏彩蛋清单（12 主线关 + 2 隐藏关 = 28 项）

### 2.1 彩蛋通用交互与触控规则
- **热区与优先级**：每个彩蛋可点击热点命中盒 **≥ 44×44 CSS px**；优先级低于环形建造菜单、选中塔位与技能瞄准态。
- **单指直达**：全部彩蛋均通过单指点击 / 顺序点按触发，零 Hover 依赖；在英雄挑战与钢铁挑战复用地图中同样可触发并计入存档（但不发影响钢铁模式平衡的额外金币）。
- **气泡样式**：圆角羊皮纸气泡（`#F7ECD4` 底、`2px #1E1714` 描边、`12px` 深棕粗字），停留 `2.6s` 自动淡出，自动避开屏幕边缘与 safe-area。

### 2.2 全 14 关彩蛋注册表（稳定 ID、精确触发条件、计数规则与排期）

| 稳定 ID（`eggId`） | 所属关卡 | 地图位置 | 精确触发条件 | 计数与重试规则 | 表现与原创改写台词（零原著专名/原文） | 对应成就 ID | 排期 |
|---|---|---|---|---|---|---|---|
| **`egg.s01.windmill_meal`** | `stage-01` 风车哨所 | 左上草坡旋转风车（M0 既有） | 非冷却期连点风车叶片 **5 次**（间隔 ≤ 2.5s） | `once_ever`；触发永久记录，单局 8s 冷却可重看 | 叶片高速狂转 2s，磨坊门弹开滚出三块金黄面包与白面粉云，围着蓝围裙的磨坊师探头喊「当心，今天的面包跑得比风快！」 | `ach.egg.morning_meal` + `ach.egg.first/ten/all` | **M3 首关优先 #1** |
| **`egg.s01.waterfall_vault`** | `stage-01` 风车哨所 | 左上瀑布水帘（M0 既有） | 非冷却期连点瀑布水帘 **6 次**（间隔 ≤ 2.5s） | `once_ever`；首次发现永久记录；战役模式下 +10 趣味金币每局限 1 次（钢铁挑战不发金币） | 水幕向两侧分开 1.8s，一只系芦苇围巾的水獭把发光铜扣收进贝壳匣，溅出 10 枚闪光小金币。它眨眼说「洗亮一颗，抵十条鱼！」 *(解锁 `secret-01` 钥匙 1/2)* | `ach.egg.waterfall_whisper` + `ach.egg.first/ten/all` | **M3 首关优先 #2** |
| `egg.s01.fluffy_sheep` | `stage-01` 风车哨所 | 右下草坡栅栏旁绵羊 | 连点绵羊 **7 次**（间隔 ≤ 2.5s） | `once_ever` | 绵羊越鼓越大第 7 次「砰」炸成漫天白绒云，光溜溜脸红小羊跑进树林：「再戳就要剪秃啦！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s02.bridge_warden` | `stage-02` 碧石古桥 | 中央碧石古桥桥头石碑 | 连点桥头石碑 **4 次**（间隔 ≤ 2.5s） | `once_ever` | 桥栏的翠铜齿轮咔哒转动，石兽鼻尖喷出一排水柱，检修牌翻出「今日洗桥，雨伞自备！」 | `ach.egg.bridge_warden` + `ach.egg.first/ten/all` | M3 |
| `egg.s02.river_skillet` | `stage-02` 碧石古桥 | 桥下浅滩闪光水面 | 连点水面反光 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 铁锅小船从芦苇中滑出，两只河虾用木勺划桨，锅底写着「今日不下锅，改下水！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s03.sleepy_oak` | `stage-03` 金穗堡垒 | 堡垒外右上最粗壮古橡树 | 连点树干 **6 次**（间隔 ≤ 2.5s） | `once_ever` | 树皮睁开一对温暖琥珀大眼打 2 秒慢哈欠抖落金叶：「急……什么……我们……刚说完……早安……」 | `ach.egg.sleepy_oak` + `ach.egg.first/ten/all` | M3 |
| `egg.s03.hay_scarecrow` | `stage-03` 金穗堡垒 | 左下金麦田里的稻草人 | 连点稻草人 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 稻草人草帽飞起惊出三只黑乌鸦，露出藏在麦垛里打盹的农庄橘猫：「别吵，今天麦田归我守！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s04.seven_beacons` | `stage-04` 白狼烽火台 | 背景雪脊 3 座未燃小石烽火台 | 按**左 → 中 → 右**顺序依次点击（错序重置） | `once_ever` | 三座石台依次喷出彩色火星，在夜空连成七点狼爪星纹。山谷传来回声「白狼盖印，山路放行！」 | `ach.egg.seven_beacons` + `ach.egg.first/ten/all` | M3 |
| `egg.s04.snow_recruit` | `stage-04` 白狼烽火台 | 冰湖岸边圆滚雪堆 | 连点雪堆 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 雪堆变成戴铁锅盔、持胡萝卜长矛的滑稽雪人哨兵挥手挑衅：「报告长官，冰雪步兵已就位！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s05.moon_door` | `stage-05` 冰穹断桥 | 左侧雪壁银蓝月纹古石门 | 连点石门 **4 次**（间隔 ≤ 2.5s） | `once_ever` | 前 3 次月盘逐格旋转，第 4 次从小窗弹出一杯热可可，门牌亮起「寒夜特供，杯子请还！」 *(解锁 `secret-01` 钥匙 2/2)* | `ach.egg.moon_door` + `ach.egg.first/ten/all` | M3 |
| `egg.s05.snow_bowling` | `stage-05` 冰穹断桥 | 右上峭壁悬雪球 | 连点雪球 **4 次**（间隔 ≤ 2.5s） | `once_ever` | 雪球滚坡变大撞飞坡底一排装饰木桩并响清脆全倒声：「十瓶全中！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s06.tally_board` | `stage-06` 寒铁雪堡 | 中路旁双刻痕木牌 | 本局同时建有弓箭系与兵营系，且两系本局击杀合计 **≥ 20** 后点木牌 **1 次** | `per_run` 前置 + `once_ever` 记录；重开清零击杀前置，已解锁记录保留 | 木牌翻出双列榛果计分盘，一只松鼠跳出来搬空两栏。「本场胜者，松果仓库！」 | `ach.egg.tally_board` + `ach.egg.first/ten/all` | M3 |
| `egg.s06.frozen_mug` | `stage-06` 寒铁雪堡 | 堡垒城门旁冰封酒桶 | 连点冰酒桶 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 冰壳裂开弹出一杯冒着白气的暖金麦酒，随后被寒风瞬间又冻成冰雕：「矮人麦酒，冰镇过头了！」 | `ach.egg.first/ten/all` | M3 |
| `egg.s07.glow_chime` | `stage-07` 星树遗迹 | 左下 4 朵大小递增荧光蘑菇 | 按**小 → 中 → 大 → 特大**顺序依次点击（错序重置） | `once_ever` | 4 朵蘑菇依次亮青碧涟漪奏四音竖琴和弦，惊起盘旋蓝萤火虫：「森林听见了你的旋律。」 | `ach.egg.first/ten/all` | M5a |
| `egg.s07.cloak_rock` | `stage-07` 星树遗迹 | 中右形似圆石的灰绿灌木 | 连点 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 苔藓石伸出六条陶土腿，挪到太阳底下晒背，留下一行小脚印。「别催，石头也要晾干呀！」 | `ach.egg.first/ten/all` | M5a |
| `egg.s08.marsh_lights` | `stage-08` 腐沼秘径 | 腐沼水面 3 盏苍白幽火 | 依次点击 **3 盏幽火**熄灭 | `once_ever` | 幽火熄灭后水下冒出吐彩虹泡泡的滑稽骷髅鱼脸：「别盯着水里看，下面只有打呼噜的鱼。」 | `ach.egg.first/ten/all` | M5a |
| `egg.s08.tiny_spider` | `stage-08` 腐沼秘径 | 右侧古树垂下银白蛛丝 | 连点蛛丝 **4 次**（间隔 ≤ 2.5s） | `once_ever` | 大眼萌蜘蛛顺丝滑下被士兵盔甲反光吓得缩回树冠：「今天这份外卖太硬核了！」 | `ach.egg.first/ten/all` | M5a |
| `egg.s09.mirror_basin` | `stage-09` 暮影圣林 | 左上星光石盆水镜 | 连点水面 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 水镜短暂映出最终章火山红光与一道小金冠倒影，随即泛涟漪散去：「镜中所见，未必尽是既定命运。」 | `ach.egg.first/ten/all` | M5a |
| `egg.s09.elven_bread` | `stage-09` 暮影圣林 | 营地旁叶包干粮篮 | 连点干粮篮 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 绿叶散开滚出 4 块薄饼，一只松鼠抱走三块还嫌不够：「三块入库，一块收租！」 | `ach.egg.first/ten/all` | M5a |
| `egg.s10.walk_sign` | `stage-10` 焦岩前哨 | 黑曜铁门旁倾斜焦黑木牌 | 连点木牌 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 木牌变成一只冒烟的铁靴，每走一步就烙出一枚笑脸。「新鞋试走，鞋底保熟！」 | `ach.egg.first/ten/all` | M5b |
| `egg.s10.lava_fish` | `stage-10` 焦岩前哨 | 岩浆池边烤鱼的背景小兵 | 连点烤鱼小兵 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 岩浆冒泡把烤鱼炸成黑炭，小兵摔棍抱头：「今天又只能啃硬干粮了！」 | `ach.egg.first/ten/all` | M5b |
| `egg.s11.great_eagles` | `stage-11` 熔炉关隘 | 第 4 波起右上云层金色光缝 | 本局 `wave >= 4` 时连点云缝 **3 次**（间隔 ≤ 2.5s） | `per_run` 波次前置 + `once_ever` 记录 | 驮着邮袋的金鹰从云缝抖落一封焦边信，信上写着「加急件，请趁热拆！」 | `ach.egg.great_eagles` + `ach.egg.first/ten/all` | M5b |
| `egg.s11.anvil_sparks` | `stage-11` 熔炉关隘 | 路旁废弃矮人巨铁砧 | 连点铁砧 **6 次**（间隔 ≤ 2.5s） | `once_ever` | 铁砧迸出六色火星，一把迷你发光短剑弹起插在砧心叮当作响：「好钢得趁热敲！」 | `ach.egg.first/ten/all` | M5b |
| `egg.s12.fiery_farewell` | `stage-12` 余烬王座 | 右上沸腾熔岩裂口边缘 | 连点熔岩裂口发光边 **6 次**（间隔 ≤ 2.5s） | `once_ever` | 熔岩里浮出三枚圣冠余烬，拼成金色冠叶，随后开出一簇火绒花。「王座歇业，花圃开张！」 | `ach.egg.first/ten/all` | M5b |
| `egg.s12.sore_eye` | `stage-12` 余烬王座 | 王座后方的熔炉风门 | 连点风门 **8 次**（间隔 ≤ 2.5s） | `once_ever` | 风门收拢成花苞，熔炉打个喷嚏，喷出一只炭灰小鸟，3 秒后风门重开。「灰尘太多，风箱请假！」 | `ach.egg.first/ten/all` | M5b |
| `egg.s12.horn_banner` | `stage-12` 余烬王座 | 堡垒城头破损古战旗 | 终极 Boss 瓦尔科恩出场后点击战旗 **3 次** | `per_run` Boss 前置 + `once_ever` 记录 | 战旗骤然燃起不灭暖金圣火，城头吹响清越冲锋号（视觉鼓舞波纹）：「今日并非落幕之时！」 | `ach.egg.first/ten/all` | M5b |
| `egg.sec01.sleeping_drake` | `secret-01` 遗忘地窖 | 秘库角落金山上打鼾的小火龙 | 连点小火龙 **6 次**（间隔 ≤ 2.5s） | `once_ever` | 小火龙被戳醒打出一个大喷嚏，吐出三串金色烟圈又翻身抱紧金币继续呼呼大睡：「谁偷拿了我一枚铜板？！」 | `ach.egg.first/ten/all` | M5b |
| `egg.sec02.constellation_owl` | `secret-02` 星陨浮岛 | 浮岛石柱顶端的银羽猫头鹰 | 连点猫头鹰 **5 次**（间隔 ≤ 2.5s） | `once_ever` | 猫头鹰振翅飞向夜空，星光沿轨迹连成一枚璀璨的余烬盾徽星座并洒下星尘：「群星铭记每一位守望者。」 | `ach.egg.first/ten/all` | M5b |

---

## 3. 成就系统清单（共 41 项，4 大分类）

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
| `ach.combat.one_hp_win` | **一线生机** | `any`（战役） | 战役模式胜利结算时 `lives === 1` | `per_run` 结算 / 重开清零（钢铁模式天生 1 血不计此项） | 名称 + 「战役模式仅剩 1 点生命赢得关卡」 | 裂纹红心迸发暖金光 |
| `ach.combat.early_waves` | **急不可耐** | `any` | 本局所有可提前波次均在倒计时结束前手动提前召唤并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「单局提前召唤全部可提前波次并获胜」 | 绯红骷髅蜡封 + 闪电纹 |
| `ach.combat.all_bosses` | **弑王之证** | `stage-03,06,09,12` | 累计击败 `boss_grulk`、`boss_skarg`、`boss_velsara`、`boss_valkorn` 全部 4 位章节 Boss | `cumulative`（按 Boss 集合去重）/ 重试保留 | 名称 + 条件 + 进度条 `n/4` | 断裂燃烧荆棘王冠 |

### 3.2 收集与彩蛋类（`collection` · 13 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息（隐藏保护谜底） | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.egg.first` | **好奇之心** | `any` | `easterEggsFound.length >= 1` | `cumulative` / 永久保留 | 名称 + 「触发任意 1 个地图隐藏互动彩蛋」 | 鎏金放大镜 + 火花 |
| `ach.egg.ten` | **秘境寻踪** | `stage-01..12` | 主线 12 关彩蛋已发现数 `>= 10` *(同步解锁 `secret-02`)* | `cumulative` / 永久保留 | 名称 + 「累计发现 10 个主线隐藏彩蛋」 + 进度条 `n/10` | 羊皮纸卷轴 + 3 红标 |
| `ach.egg.all` | **奥瑞利亚八卦王** | `all` | `easterEggsFound.length >= 28`（主线 26 + 隐藏关 2） | `cumulative` / 永久保留 | **`secret: true`**：标题 `???（隐藏成就）`，线索「奥瑞利亚每片树叶、山岩与秘境都藏着故事」+ 进度 `n/28` | 满星金冠 + 紫金光环 |
| `ach.egg.secret_stages` | **秘境行者** | `secret-01,02` | 解锁并通关全部 2 个隐藏关（`secret-01` 与 `secret-02`） | `cumulative`（按隐藏关去重）/ 永久保留 | **`secret: true`**：标题 `???（隐藏成就）`，线索「传闻奥瑞利亚的地图边缘还藏着两处秘境」+ 进度 `n/2` | 紫金双钥匙交叉徽章 |
| `ach.collection.bestiary` | **博物学者** | `campaign` | 图鉴中全部 10 类常规敌、4 位章节 Boss 与 20 种防御塔形态条目均已解锁（不依赖隐藏关专属内容） | `cumulative`（按条目 ID 去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/34` | 精装红皮魔典 + 金锁扣 |
| `ach.egg.morning_meal` | **再来一顿早茶** | `stage-01` | 触发 `egg.s01.windmill_meal` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「去《风车哨所》仔细看看那座磨坊」 | 金黄圆面包 + 麦穗 |
| `ach.egg.waterfall_whisper` | **水幕下的低语** | `stage-01` | 触发 `egg.s01.waterfall_vault` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《风车哨所》的水帘后面似乎藏着东西」 | 蓝波环绕发光铜扣 |
| `ach.egg.bridge_warden` | **古桥大扫除** | `stage-02` | 触发 `egg.s02.bridge_warden` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《碧石古桥》桥头石碑似在守望」 | 翠铜齿轮与喷泉拱桥 |
| `ach.egg.sleepy_oak` | **慢条斯理的古林** | `stage-03` | 触发 `egg.s03.sleepy_oak` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「礼貌敲敲《金穗堡垒》外最古老的大树」 | 琥珀双眸树皮徽记 |
| `ach.egg.seven_beacons` | **群峰传火** | `stage-04` | 触发 `egg.s04.seven_beacons` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《白狼烽火台》远山沉睡着几座冷石台」 | 三座雪峰燃起金焰 |
| `ach.egg.moon_door` | **月下热饮** | `stage-05` | 触发 `egg.s05.moon_door` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「《冰穹断桥》岩壁有扇刻着月纹的石门」 | 银蓝拱门 + 发光新月 |
| `ach.egg.tally_board` | **松鼠裁判** | `stage-06` | 触发 `egg.s06.tally_board` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「在《寒铁雪堡》让长弓与近战一较高下」 | 双列榛果计分盘 |
| `ach.egg.great_eagles` | **高温邮差** | `stage-11` | 触发 `egg.s11.great_eagles` | `once_ever` / 永久保留 | **`secret: true`**：标题 `???（隐藏彩蛋）`，线索「在《熔炉关隘》战至中盘抬头望向云缝」 | 展翼金鹰 + 漂浮金羽 |

### 3.3 挑战类（`challenge` · 12 项，完整接入英雄/钢铁挑战）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息 | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.challenge.perfect_stage` | **滴水不漏** | `any` | 任意主线关战役模式无漏怪获 3 星 | `per_run` 结算 / 重开清零 | 名称 + 「任意主线关无漏怪获 3 星通关」 | 三颗叠放无瑕金星 |
| `ach.challenge.greenvale_3star` | **翠谷守护神** | `stage-01..03` | 第 1–3 关历史最高星数均为 `3` | `cumulative` / 重试不降星 | 名称 + 条件 + 进度条 `n/3` | 翡翠橡叶花环盾牌 |
| `ach.challenge.all_36_stars` | **奥瑞利亚荣光** | `stage-01..12` | 全部 12 主线关历史最高星数合计 `=== 36` | `cumulative` / 重试不降星 | 名称 + 条件 + 进度条 `n/36` | 璀璨 36 星鎏金圣冠 |
| `ach.challenge.veteran_one` | **老兵试炼** | `any` | `difficulty === 'veteran'` 下赢得任意 1 关 | `per_run` 结算 / 重开清零 | 名称 + 「老兵难度通关任意 1 关」 | 银钢战盔 + 交叉划痕 |
| `ach.challenge.veteran_all` | **铁血统帅** | `stage-01..12` | 全部 12 主线关均拥有 `veteran` 难度通关记录 | `cumulative`（按关去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/12` | 黑曜重盔 + 燃烧红缨 |
| **`ach.challenge.heroic_one`** | **英雄初试** | `stage-01..12` | 完成任意 1 关**英雄挑战**（限定塔种、精英大波、无漏怪） | `cumulative`（`heroicCleared.length >= 1`）/ 永久保留 | 名称 + 「完成任意 1 关英雄挑战」 | 银蓝双翼徽章 |
| **`ach.challenge.heroic_all`** | **传奇守望者** | `stage-01..12` | 完成全部 12 关**英雄挑战** | `cumulative`（按关去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/12` | 鎏金羽翼皇家盾章 |
| **`ach.challenge.iron_one`** | **钢铁意志** | `stage-01..12` | 完成任意 1 关**钢铁挑战**（1 命、禁全局技能、限定塔种） | `cumulative`（`ironCleared.length >= 1`）/ 永久保留 | 名称 + 「完成任意 1 关钢铁挑战」 | 暗铁重拳与红星 |
| **`ach.challenge.iron_all`** | **不屈铁壁** | `stage-01..12` | 完成全部 12 关**钢铁挑战** | `cumulative`（按关去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/12` | 黑曜铁拳冠冕徽章 |
| `ach.challenge.only_archer` | **箭雨倾城** | `any`（战役） | 整局（含已售塔）仅建造过 `archer` 系塔并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「战役模式仅造弓箭系塔通关任意关」 | 翡翠三箭齐发徽章 |
| `ach.challenge.steel_powder` | **钢铁堡垒** | `any`（战役） | 整局仅建造过 `barracks` 与 `artillery` 系塔（各 ≥ 1）并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「战役模式仅用兵营与火炮通关任意关」 | 钴蓝盾牌叠加炽红炮弹 |
| `ach.challenge.max_5_towers` | **以少胜多** | `any`（战役） | 整局任一时刻场上存活塔数峰值 `<= 5` 并获胜 | `per_run` 结算 / 重开清零 | 名称 + 「场上同时不超过 5 座塔通关任意关」 | 极简五角星石阵徽标 |

### 3.4 成长类（`progression` · 6 项）
| 稳定 ID（`achievementId`） | 名称 | 所属关卡 | 精确触发条件 | `scope` / 重试规则 | 未解锁时可见信息 | 图标草图（32×32） |
|---|---|---|---|---|---|---|
| `ach.prog.first_lv4` | **匠心初成** | `any` | 首次将任意塔升级至任意 Lv4 分支 | `once_ever` / 触发即永久保留 | 名称 + 「首次将防御塔升至 Lv4 专精分支」 | 金色铁砧 + 向上三尖箭 |
| `ach.prog.all_8_lv4` | **全系宗师** | `campaign` | 历史累计建造过全部 8 种 Lv4 专精分支塔 | `cumulative`（按分支 ID 去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/8` | 八角金轮 + 中心星核 |
| `ach.prog.hero_max` | **英雄历练** | `campaign` | 任意 1 位英雄等级达到 `Lv.10` | `once_ever` / 永久保留 | 名称 + 「任意一位英雄升至满级 Lv.10」 | 金色英雄圆环 + 皇冠 `10` |
| `ach.prog.all_heroes` | **三英聚首** | `campaign` | 3 位英雄（凯兰、艾拉莉雅、博瑞克）均至少出战并完成 1 关 | `cumulative`（按英雄去重）/ 永久保留 | 名称 + 条件 + 进度条 `n/3` | 剑 / 月杖 / 战锤三器汇聚 |
| `ach.prog.upgrades_25` | **星盘满辉** | `campaign` | 天赋星盘累计已投入星星总数 `>= 25`（仅消耗主线 36 星池；英雄/钢铁徽章独立记账不混入） | `once_ever` / 触发即永久保留（洗点不回滚） | 名称 + 条件 + 进度条 `n/25` | 旋转双层青金星盘 |
| `ach.prog.campaign_clear` | **余烬圣冠** | `stage-12` | 通关第 12 关《余烬王座》，击败终极 Boss 瓦尔科恩 | `once_ever` / 永久保留 | 名称 + 「击败烬蚀领主，完成全部 12 关主线战役」 | 完整燃火余烬堡垒主盾徽 |

---

## 4. 成就界面、解锁提示弹窗与小屏触控 UI 规范

### 4.1 战场实时解锁提示（Unlock Toast）
> 绝不暂停游戏、绝不遮挡顶部左右 HUD 与建造热区；桌面与移动端始终水平居中直立显示。

- **位置与 Safe-Area**：
  - **桌面（`1280×720`）与平板（`768×1024`）**：水平居中，`top: max(12px, env(safe-area-inset-top))`，宽 `348px × 62px`。
  - **手机竖屏（`390×844`）**：宽度 `min(calc(100vw - 24px), 336px)`，位于顶部资源条正下方 `top: calc(max(10px, env(safe-area-inset-top)) + 52px)`。
  - **手机横屏（`844×390`）**：紧凑高度 `50px`，宽 `300px`，居中 `top: max(8px, env(safe-area-inset-top))`（位于左上资源条与右上控制钮之间的中段空隙）。
- **材质与隐藏态区分**：
  - 普通成就：深核桃木底 `rgba(30,22,18,0.95)` + 外墨框 `2.5px #1E1714` + 暖金内边 `1.5px #E5A93B`。
  - 隐藏彩蛋 / 隐藏关成就：内边改为**秘法紫金脉冲边 `#B16CEB → #FFE787`**，标签文案为 `隐藏成就解锁`。
- **动效、队列与触控关闭**：
  - `260ms` 弹性下弹进场 → 停留 `3200ms` → `220ms` 上滑淡出；多成就 FIFO 排队（间隔 `220ms`）；整张 Toast 卡片（≥ 44px 高）点击或上滑即可立即收起，外部 `pointer-events: none`。

### 4.2 成就殿堂弹窗（Achievements Hall · M3）
- **入口**：世界地图底部战略栏第 4 枚徽章 **「🏆 成就殿堂 (`14/41`)」**，以及开始界面次按钮行。
- **分类页签（5 枚，命中盒 ≥ 44×44 CSS px）**：`全部(41)` / `战斗(10)` / `彩蛋与收集(13)` / `挑战(12)` / `成长(6)`。
- **三态卡片**：
  1. **已解锁**：亮羊皮纸 `#FFF7E2` + 金边 `2px #D69B2E` + 彩色 32×32 徽章 + 右上翡翠 `✔` 与解锁日期。
  2. **未解锁（公开）**：旧纸暗底 `rgba(180,156,118,0.42)` + 灰石低饱和图标 + 清晰条件 + 底部 `6px` 进度条（`current / target`）。
  3. **未解锁（隐藏 `secret: true`）**：暗紫薄底 `rgba(74,52,92,0.14)` + 紫金问号蜡封章 + 标题 `???（隐藏彩蛋/隐藏成就）` + 斜体探索线索（不剧透触发步骤）。

### 4.3 成就殿堂的小屏与触控适配规范（M3 必检）
- **桌面 `1280×720`**：居中弹窗 `min(92vw, 920px) × min(86vh, 620px)`，主体 **3 列** 卡片网格。
- **平板 `768×1024`**：居中弹窗 `92vw × 84vh`，主体 **2 列** 卡片网格。
- **手机竖屏 `390×844`**：近全屏卷轴（宽 `100vw - 16px`，高 `calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 16px)`），主体 **1 列** 列表；分类标签栏支持横向流畅滑动。
- **手机横屏 `844×390`**：全宽安全区弹窗，顶栏压缩为单行 `48px`，主体 **2 列** 网格。
- **触控与多输入**：关闭钮与分类页签均 **≥ 44×44 CSS px**；仅卡片列表容器允许纵向触控滚动（`touch-action: pan-y; overscroll-behavior: contain`），禁止穿透滚动底层画布；键盘/手柄支持方向键切换与高对比金框聚焦，`Esc` / `B` 关闭。

### 4.4 M3 本地存档数据结构契约（`src/save/schema.ts`）
```ts
export interface AchievementSaveV2 {
  version: 2;
  campaignStars: Record<string, number>;      // 仅主线 'stage-01'..'stage-12' -> 0..3（与挑战徽章严格分离）
  challengeBadges: {                          // 按关、按模式独立记录徽章
    heroic: string[];                         // 已获英雄徽章的主线 stageId 列表（最多 12）
    iron: string[];                           // 已获钢铁徽章的主线 stageId 列表（最多 12）
  };
  secretStages: {
    unlocked: string[];                       // ['secret-01', 'secret-02']
    cleared: string[];                        // ['secret-01', 'secret-02']
  };
  easterEggsFound: string[];                  // 稳定 eggId 列表，如 ['egg.s01.windmill_meal']
  unlocked: Record<string, number>;           // achievementId -> unlockedAt (epoch ms)
  progress: Record<string, number>;           // achievementId -> 当前累计数值
  sets: {                                     // 去重集合型累计项
    bossesDefeated: string[];                 // ['boss_grulk', 'boss_skarg', 'boss_velsara', 'boss_valkorn']
    lv4BranchesBuilt: string[];               // ['archer_4a', ...]
    veteranStagesCleared: string[];           // ['stage-01', ...]
    bestiarySeen: string[];                   // 10 常规敌 + 4 Boss + 20 塔形态 ID
    heroesClearedWith: string[];              // ['hero_kaelen', 'hero_elara', 'hero_borrik']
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

### 2) 英雄挑战徽章（银蓝羽翼章）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M16 5L25 9V16.5C25 22.2 20.8 26.2 16 28C11.2 26.2 7 22.2 7 16.5V9L16 5Z" fill="#3869B0" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M9.5 13C12 13 14 14.5 16 17C18 14.5 20 13 22.5 13C21.5 17 19.5 20 16 22C12.5 20 10.5 17 9.5 13Z" fill="#E6F2FF" stroke="#1E1714" stroke-width="1.8" stroke-linejoin="round"/>
</svg>
```

### 3) 钢铁挑战徽章（暗铁金星盾）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <polygon points="16,4 27,10 25,22 16,28 7,22 5,10" fill="#434854" stroke="#1E1714" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M16 9.5L18.1 14L23 14.6L19.4 18L20.4 22.8L16 20.4L11.6 22.8L12.6 18L9 14.6L13.9 14Z" fill="#FFE787" stroke="#1E1714" stroke-width="1.8" stroke-linejoin="round"/>
</svg>
```

### 4) 隐藏彩蛋未解锁蜡封（问号紫金章）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <circle cx="16" cy="16" r="12.5" fill="#5D3A8A" stroke="#1E1714" stroke-width="2.5"/>
  <circle cx="16" cy="16" r="9.2" fill="none" stroke="#D5A6FF" stroke-width="1.4" stroke-dasharray="3 2.5"/>
  <path d="M12.8 12.5C12.8 10.6 14.2 9.4 16.1 9.4C18 9.4 19.3 10.6 19.3 12.3C19.3 13.8 18.2 14.5 17.1 15.2C16.3 15.7 16 16.2 16 17.4" fill="none" stroke="#FFE787" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="16" cy="21.5" r="1.6" fill="#FFE787"/>
</svg>
```

### 5) 战斗类代表徽章（交叉剑盾）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M16 4L26 8V16C26 22.2 21.5 26.5 16 28.5C10.5 26.5 6 22.2 6 16V8L16 4Z" fill="#C9382E" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <path d="M11 21L21 11M21 21L11 11" stroke="#FFE787" stroke-width="2.6" stroke-linecap="round"/>
</svg>
```

### 6) 满星圣冠（`ach.challenge.all_36_stars`）
```svg
<svg viewBox="0 0 32 32" width="32" height="32" xmlns="http://www.w3.org/2000/svg">
  <path d="M5 22L7.5 10L13 15.5L16 8L19 15.5L24.5 10L27 22Z" fill="#E5A93B" stroke="#1E1714" stroke-width="2.4" stroke-linejoin="round"/>
  <rect x="6" y="22" width="20" height="4.5" rx="1.5" fill="#FFE787" stroke="#1E1714" stroke-width="2"/>
  <circle cx="16" cy="18" r="2" fill="#D93838"/>
</svg>
```
