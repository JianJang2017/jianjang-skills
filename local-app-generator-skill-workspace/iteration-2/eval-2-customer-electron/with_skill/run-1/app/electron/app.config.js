/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 由 scaffold.js 根据 spec.json 生成。
 */
window.APP_CONFIG = {
  "title": "客户管理系统",
  "menuGroups": [
    {
      "key": "crm",
      "name": "客户关系",
      "icon": "user",
      "sort": 10
    }
  ],
  "objects": [
    {
      "object_key": "customer",
      "object_name": "客户档案",
      "description": "管理客户基本信息、联系方式和等级",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "name",
          "label": "客户姓名",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "company",
          "label": "公司",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "phone",
          "label": "联系电话",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "email",
          "label": "邮箱",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "level",
          "label": "客户等级",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false,
          "options": [
            "普通",
            "VIP",
            "钻石"
          ]
        },
        {
          "field_key": "is_active",
          "label": "是否活跃",
          "type": "switch",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [],
      "enable": true,
      "menu": {
        "group": "crm",
        "name": "客户档案",
        "icon": "user",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "张伟",
          "company": "华信科技有限公司",
          "phone": "13800138001",
          "email": "zhangwei@huaxin.com",
          "level": "钻石",
          "is_active": true
        },
        {
          "name": "李娜",
          "company": "明远贸易",
          "phone": "13900139002",
          "email": "lina@mingyuan.cn",
          "level": "VIP",
          "is_active": true
        },
        {
          "name": "王强",
          "company": "个人",
          "phone": "13700137003",
          "email": "wangqiang@example.com",
          "level": "普通",
          "is_active": false
        }
      ],
      "display_field": "name"
    }
  ]
};
