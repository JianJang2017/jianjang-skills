/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 模板自带的示例配置；scaffold.js 生成应用时会根据 spec.json 覆盖此文件。
 */
window.APP_CONFIG = {
  title: '本地应用示例',

  // 菜单分组（可选）
  menuGroups: [
    { key: 'business', name: '业务管理', icon: 'folder', sort: 10 },
  ],

  // 业务对象定义
  objects: [
    {
      object_key: 'product',
      object_name: '产品档案',
      description: '管理产品基本信息',
      fields: [
        { field_key: 'name', label: '产品名称', type: 'text', required: true, show_table: true },
        { field_key: 'category', label: '分类', type: 'select', options: ['电子产品', '家居用品', '食品饮料', '其他'], show_table: true },
        { field_key: 'price', label: '价格', type: 'number', required: true, show_table: true },
        { field_key: 'stock', label: '库存', type: 'number', show_table: true },
        { field_key: 'launch_date', label: '上架日期', type: 'date', show_table: true },
        { field_key: 'available', label: '是否可售', type: 'switch', show_table: true },
        { field_key: 'description', label: '备注', type: 'textarea', show_table: false },
      ],
      menu: { group: 'business', name: '产品档案', icon: 'box', sort: 10 },
      sampleData: [
        { name: '智能手环', category: '电子产品', price: 299, stock: 50, launch_date: '2024-01-15', available: true, description: '支持心率监测和睡眠追踪' },
        { name: '保温杯', category: '家居用品', price: 89, stock: 120, launch_date: '2024-02-01', available: true, description: '304不锈钢，保温12小时' },
      ],
    },
    {
      object_key: 'customer',
      object_name: '客户信息',
      description: '客户联系方式与备注',
      fields: [
        { field_key: 'name', label: '客户姓名', type: 'text', required: true, show_table: true },
        { field_key: 'phone', label: '联系电话', type: 'text', required: true, show_table: true },
        { field_key: 'email', label: '邮箱', type: 'text', show_table: true },
        { field_key: 'level', label: '客户等级', type: 'select', options: ['普通', 'VIP', '黄金'], show_table: true },
        { field_key: 'active', label: '活跃', type: 'switch', show_table: true },
        { field_key: 'notes', label: '备注', type: 'textarea', show_table: false },
      ],
      menu: { group: 'business', name: '客户信息', icon: 'user', sort: 20 },
      sampleData: [
        { name: '张三', phone: '13800138000', email: 'zhangsan@example.com', level: 'VIP', active: true, notes: '老客户，重要' },
      ],
    },
  ],
};
