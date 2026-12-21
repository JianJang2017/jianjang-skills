/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 由 scaffold.js 根据 spec.json 生成。
 */
window.APP_CONFIG = {
  "title": "订单管理系统",
  "menuGroups": [
    {
      "key": "base",
      "name": "基础档案",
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
      "description": "产品名称、编码、单价、库存",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "name",
          "label": "产品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "code",
          "label": "产品编码",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "stock",
          "label": "库存",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [],
      "enable": true,
      "menu": {
        "group": "base",
        "name": "产品档案",
        "icon": "box",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "手机",
          "code": "P001",
          "price": 5000,
          "stock": 100
        },
        {
          "name": "蓝牙耳机",
          "code": "P002",
          "price": 200,
          "stock": 300
        }
      ],
      "display_field": "name"
    },
    {
      "object_key": "order",
      "object_name": "销售订单",
      "description": "销售订单主信息，明细在详情页查看",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "order_no",
          "label": "订单号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "customer",
          "label": "客户",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "order_date",
          "label": "下单日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "total_amount",
          "label": "订单总金额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [
        {
          "type": "sum",
          "target": "total_amount",
          "detail": "order_item",
          "field": "subtotal"
        }
      ],
      "enable": true,
      "menu": {
        "group": "sales",
        "name": "销售订单",
        "icon": "cart",
        "sort": 10
      },
      "sampleData": [
        {
          "order_no": "ORD001",
          "customer": "张三",
          "order_date": "2024-01-15",
          "_details": {
            "order_item": [
              {
                "product_id": 1,
                "quantity": 1,
                "unit_price": 5000
              },
              {
                "product_id": 2,
                "quantity": 2,
                "unit_price": 200
              }
            ]
          }
        }
      ],
      "display_field": "order_no"
    },
    {
      "object_key": "order_item",
      "object_name": "订单明细",
      "description": "",
      "object_type": "detail",
      "parent_key": "order",
      "fields": [
        {
          "field_key": "product_id",
          "label": "产品",
          "type": "reference",
          "required": true,
          "show_table": true,
          "width": null,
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
          "readonly": false
        },
        {
          "field_key": "unit_price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "subtotal",
          "label": "小计",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": true,
          "formula": "quantity * unit_price"
        }
      ],
      "rules": [],
      "enable": true,
      "menu": false,
      "display_field": "product_id"
    }
  ]
};
