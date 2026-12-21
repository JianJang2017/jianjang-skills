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
      "description": "管理客户姓名、公司、联系方式、等级和活跃状态",
      "fields": [
        {
          "field_key": "name",
          "label": "客户姓名",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "company",
          "label": "公司",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "phone",
          "label": "联系电话",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "email",
          "label": "邮箱",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "level",
          "label": "客户等级",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "普通",
            "VIP",
            "钻石"
          ]
        },
        {
          "field_key": "active",
          "label": "是否活跃",
          "type": "switch",
          "required": false,
          "show_table": true,
          "width": null
        }
      ],
      "menu": {
        "group": "crm",
        "name": "客户档案",
        "icon": "user",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "张伟",
          "company": "华星科技有限公司",
          "phone": "13800138001",
          "email": "zhangwei@huaxing.com",
          "level": "钻石",
          "active": true
        },
        {
          "name": "李娜",
          "company": "云帆贸易",
          "phone": "13900139002",
          "email": "lina@yunfan.cn",
          "level": "VIP",
          "active": true
        },
        {
          "name": "王强",
          "company": "宏达建材",
          "phone": "13700137003",
          "email": "wangqiang@hongda.com",
          "level": "普通",
          "active": false
        }
      ]
    }
  ]
};
