window.APP_CONFIG = {
  "title": "订单管理系统",
  "menuGroups": [
    {
      "key": "inventory",
      "name": "库存管理",
      "icon": "box",
      "sort": 10
    },
    {
      "key": "sales",
      "name": "销售管理",
      "icon": "cart",
      "sort": 20
    }
  ],
  "objects": [
    {
      "object_key": "product",
      "object_name": "产品档案",
      "description": "管理产品基本信息、库存和价格",
      "fields": [
        {
          "field_key": "name",
          "label": "产品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "sku",
          "label": "产品编码",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "category",
          "label": "分类",
          "type": "select",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false,
          "options": [
            "电子产品",
            "家居用品",
            "办公文具"
          ]
        },
        {
          "field_key": "price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "stock",
          "label": "库存数量",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "available",
          "label": "可售",
          "type": "switch",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        }
      ],
      "menu": {
        "group": "inventory",
        "name": "产品档案",
        "icon": "box",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "无线鼠标",
          "sku": "MS-001",
          "category": "电子产品",
          "price": 89,
          "stock": 50,
          "available": true
        },
        {
          "name": "机械键盘",
          "sku": "KB-001",
          "category": "电子产品",
          "price": 299,
          "stock": 30,
          "available": true
        },
        {
          "name": "蓝牙耳机",
          "sku": "HP-001",
          "category": "电子产品",
          "price": 199,
          "stock": 40,
          "available": true
        },
        {
          "name": "记事本",
          "sku": "NB-001",
          "category": "办公文具",
          "price": 12,
          "stock": 200,
          "available": true
        }
      ]
    },
    {
      "object_key": "customer",
      "object_name": "客户信息",
      "description": "记录客户联系方式和等级",
      "fields": [
        {
          "field_key": "name",
          "label": "客户姓名",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "company",
          "label": "公司名称",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "phone",
          "label": "联系电话",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "email",
          "label": "邮箱",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "level",
          "label": "客户等级",
          "type": "select",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false,
          "options": [
            "普通",
            "银卡",
            "金卡",
            "钻石"
          ]
        },
        {
          "field_key": "active",
          "label": "活跃",
          "type": "switch",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        }
      ],
      "menu": {
        "group": "sales",
        "name": "客户信息",
        "icon": "user",
        "sort": 5
      },
      "sampleData": [
        {
          "name": "张三",
          "company": "某科技公司",
          "phone": "13800138000",
          "email": "zhangsan@example.com",
          "level": "金卡",
          "active": true
        },
        {
          "name": "李四",
          "company": "某贸易公司",
          "phone": "13900139000",
          "email": "lisi@example.com",
          "level": "银卡",
          "active": true
        }
      ]
    },
    {
      "object_key": "order",
      "object_name": "销售订单",
      "description": "管理销售订单及明细",
      "fields": [
        {
          "field_key": "order_no",
          "label": "订单号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "customer_id",
          "label": "客户",
          "type": "reference",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false,
          "ref_object": "customer",
          "ref_display_field": "name",
          "cascade_fields": {}
        },
        {
          "field_key": "order_date",
          "label": "下单日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false
        },
        {
          "field_key": "status",
          "label": "状态",
          "type": "select",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": false,
          "readonly": false,
          "options": [
            "待处理",
            "已发货",
            "已完成",
            "已取消"
          ]
        },
        {
          "field_key": "total_amount",
          "label": "总金额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "computed": true,
          "readonly": true
        },
        {
          "field_key": "notes",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null,
          "computed": false,
          "readonly": false
        }
      ],
      "menu": {
        "group": "sales",
        "name": "销售订单",
        "icon": "cart",
        "sort": 10
      },
      "sampleData": [
        {
          "order_no": "ORD-20240101-001",
          "customer_id": 1,
          "order_date": "2024-01-01",
          "status": "已完成",
          "notes": "首单优惠",
          "_details": [
            {
              "product_id": 1,
              "quantity": 2,
              "unit_price": 89
            },
            {
              "product_id": 3,
              "quantity": 1,
              "unit_price": 199
            }
          ]
        },
        {
          "order_no": "ORD-20240102-001",
          "customer_id": 2,
          "order_date": "2024-01-02",
          "status": "待处理",
          "notes": "",
          "_details": [
            {
              "product_id": 2,
              "quantity": 1,
              "unit_price": 299
            },
            {
              "product_id": 4,
              "quantity": 10,
              "unit_price": 12
            }
          ]
        }
      ],
      "subModel": {
        "name": "订单明细",
        "fields": [
          {
            "field_key": "product_id",
            "label": "产品",
            "type": "reference",
            "required": true,
            "show_table": true,
            "width": null,
            "computed": false,
            "readonly": false,
            "ref_object": "product",
            "ref_display_field": "name",
            "cascade_fields": {
              "price": "unit_price"
            }
          },
          {
            "field_key": "quantity",
            "label": "数量",
            "type": "number",
            "required": true,
            "show_table": true,
            "width": null,
            "computed": false,
            "readonly": false
          },
          {
            "field_key": "unit_price",
            "label": "单价",
            "type": "number",
            "required": true,
            "show_table": true,
            "width": null,
            "computed": false,
            "readonly": false
          },
          {
            "field_key": "subtotal",
            "label": "小计",
            "type": "number",
            "required": false,
            "show_table": true,
            "width": null,
            "computed": true,
            "readonly": true
          }
        ]
      },
      "computed_fields": {
        "total_amount": {
          "type": "sum",
          "source": "subModel",
          "field": "subtotal"
        }
      }
    }
  ]
};
