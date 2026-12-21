## ADDED Requirements

### Requirement: 列表查询下推
对象列表页 SHALL 用 SQL 完成筛选、关键字搜索、排序、分页和总数统计，每次只从数据库读取当前页的记录。查询结果 MUST 与原来在内存中过滤的结果一致：下拉筛选按存储值相等匹配；开关筛选按布尔值匹配；关键字搜索对文本、多行文本、下拉、数字、日期字段做不区分大小写的包含匹配，对关联字段按目标记录显示字段匹配。所有用户输入 MUST 通过参数绑定传入，字段标识 MUST 经过 `KEY_RE` 校验后才能拼入 JSON 路径。

#### Scenario: 筛选加搜索
- **WHEN** 用户在工单列表筛选状态“处理中”并搜索“投影仪”
- **THEN** 数据库只返回当前页最多 20 条匹配记录，分页显示总数

#### Scenario: 按关联对象名称搜索
- **WHEN** 用户在销售单列表搜索客户名称“张三”
- **THEN** 客户为“张三”的销售单出现在结果中

### Requirement: 排序
列表 SHALL 默认按 `id` 倒序，并支持点击列头按该字段升序/降序排序；数字字段 MUST 按数值排序，日期字段按日期排序。

#### Scenario: 按金额排序
- **WHEN** 用户点击“金额”列头
- **THEN** 记录按金额数值从小到大排列，再次点击变为从大到小

### Requirement: 跨页操作
全选、批量删除和 CSV 导出 SHALL 作用于当前筛选条件下的全部记录，而不只是当前页。CSV 导出 MUST 按每批 1000 条分批读取。

#### Scenario: 导出筛选结果
- **WHEN** 筛选结果共 3500 条，用户点击导出 CSV
- **THEN** 导出的文件包含全部 3500 条

### Requirement: 表达式索引
字段 SHALL 支持 `indexed: true`。应用启动和 spec 迁移后，系统 MUST 为每个带 `indexed` 的字段维护部分表达式索引 `idx_od_<object_key>_<field_key>`，定义为 `ON sys_object_data(json_extract(data_json,'$.<field_key>')) WHERE object_key='<object_key>'`；取消 `indexed` 后 MUST 删除对应索引。

#### Scenario: 10 万条数据筛选
- **WHEN** 工单对象有 10 万条记录，`status` 字段 `indexed: true`，用户按状态筛选
- **THEN** 首页结果在 500 ms 内返回（在主流笔记本的 Chrome 中测量）
