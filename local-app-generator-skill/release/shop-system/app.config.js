window.APP_CONFIG = {
  "title": "小卖铺进销存管理系统",
  "menuGroups": [
    {
      "key": "goods",
      "name": "📦 商品管理",
      "icon": "box",
      "sort": 10
    },
    {
      "key": "business",
      "name": "💰 进销业务",
      "icon": "cart",
      "sort": 20
    },
    {
      "key": "basic",
      "name": "📋 基础资料",
      "icon": "folder",
      "sort": 30
    }
  ],
  "objects": [
    {
      "object_key": "product",
      "object_name": "商品档案",
      "description": "管理所有商品的基本信息、价格和库存",
      "fields": [
        {
          "field_key": "name",
          "label": "商品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "category",
          "label": "商品分类",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "饮料",
            "零食",
            "日用品",
            "烟酒",
            "其他"
          ]
        },
        {
          "field_key": "barcode",
          "label": "条码",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "unit",
          "label": "单位",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "瓶",
            "包",
            "盒",
            "袋",
            "个",
            "件",
            "条"
          ]
        },
        {
          "field_key": "cost_price",
          "label": "进货价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "sale_price",
          "label": "零售价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "stock",
          "label": "当前库存",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "min_stock",
          "label": "最低库存预警",
          "type": "number",
          "required": false,
          "show_table": false,
          "width": null
        },
        {
          "field_key": "status",
          "label": "状态",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "在售",
            "停售"
          ]
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "goods",
        "name": "商品档案",
        "icon": "box",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "可口可乐 500ml",
          "category": "饮料",
          "barcode": "6901668001764",
          "unit": "瓶",
          "cost_price": 2.5,
          "sale_price": 3.5,
          "stock": 48,
          "min_stock": 20,
          "status": "在售",
          "remark": ""
        },
        {
          "name": "卫龙辣条 大面筋",
          "category": "零食",
          "barcode": "6921347520012",
          "unit": "包",
          "cost_price": 1,
          "sale_price": 1.5,
          "stock": 100,
          "min_stock": 30,
          "status": "在售",
          "remark": ""
        },
        {
          "name": "中华香烟（软）",
          "category": "烟酒",
          "barcode": "6901028300018",
          "unit": "包",
          "cost_price": 45,
          "sale_price": 55,
          "stock": 20,
          "min_stock": 5,
          "status": "在售",
          "remark": "需验证年龄"
        },
        {
          "name": "洗洁精 500g",
          "category": "日用品",
          "barcode": "6902208984567",
          "unit": "瓶",
          "cost_price": 5,
          "sale_price": 8,
          "stock": 15,
          "min_stock": 5,
          "status": "在售",
          "remark": ""
        }
      ]
    },
    {
      "object_key": "purchase",
      "object_name": "进货记录",
      "description": "记录每次进货的详细信息",
      "fields": [
        {
          "field_key": "purchase_date",
          "label": "进货日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "product_name",
          "label": "商品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "supplier",
          "label": "供应商",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "quantity",
          "label": "进货数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "unit_price",
          "label": "进货单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "total_amount",
          "label": "进货总额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "payment_status",
          "label": "付款状态",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "已付款",
            "未付款",
            "部分付款"
          ]
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "business",
        "name": "进货记录",
        "icon": "📥",
        "sort": 10
      },
      "sampleData": [
        {
          "purchase_date": "2024-11-25",
          "product_name": "可口可乐 500ml",
          "supplier": "百事饮料批发",
          "quantity": 50,
          "unit_price": 2.5,
          "total_amount": 125,
          "payment_status": "已付款",
          "remark": "整箱进货"
        },
        {
          "purchase_date": "2024-11-28",
          "product_name": "卫龙辣条 大面筋",
          "supplier": "零食批发市场",
          "quantity": 100,
          "unit_price": 1,
          "total_amount": 100,
          "payment_status": "已付款",
          "remark": ""
        }
      ]
    },
    {
      "object_key": "sale",
      "object_name": "销售记录",
      "description": "记录每笔销售的详细信息",
      "fields": [
        {
          "field_key": "sale_date",
          "label": "销售日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "product_name",
          "label": "商品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "quantity",
          "label": "销售数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "unit_price",
          "label": "销售单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "total_amount",
          "label": "销售总额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "payment_method",
          "label": "付款方式",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "现金",
            "微信",
            "支付宝",
            "银行卡"
          ]
        },
        {
          "field_key": "customer_name",
          "label": "客户姓名",
          "type": "text",
          "required": false,
          "show_table": false,
          "width": null
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "business",
        "name": "销售记录",
        "icon": "📤",
        "sort": 20
      },
      "sampleData": [
        {
          "sale_date": "2024-11-30",
          "product_name": "可口可乐 500ml",
          "quantity": 2,
          "unit_price": 3.5,
          "total_amount": 7,
          "payment_method": "微信",
          "customer_name": "",
          "remark": ""
        },
        {
          "sale_date": "2024-11-30",
          "product_name": "卫龙辣条 大面筋",
          "quantity": 5,
          "unit_price": 1.5,
          "total_amount": 7.5,
          "payment_method": "现金",
          "customer_name": "",
          "remark": ""
        },
        {
          "sale_date": "2024-11-30",
          "product_name": "中华香烟（软）",
          "quantity": 1,
          "unit_price": 55,
          "total_amount": 55,
          "payment_method": "支付宝",
          "customer_name": "李先生",
          "remark": "常客"
        }
      ]
    },
    {
      "object_key": "supplier",
      "object_name": "供应商信息",
      "description": "管理供应商的联系方式和基本信息",
      "fields": [
        {
          "field_key": "name",
          "label": "供应商名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "contact_person",
          "label": "联系人",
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
          "field_key": "address",
          "label": "地址",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "category",
          "label": "主营类别",
          "type": "select",
          "required": false,
          "show_table": true,
          "width": null,
          "options": [
            "饮料",
            "零食",
            "日用品",
            "烟酒",
            "综合"
          ]
        },
        {
          "field_key": "credit_days",
          "label": "账期（天）",
          "type": "number",
          "required": false,
          "show_table": false,
          "width": null
        },
        {
          "field_key": "status",
          "label": "合作状态",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "合作中",
            "已停止"
          ]
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "basic",
        "name": "供应商信息",
        "icon": "👥",
        "sort": 10
      },
      "sampleData": [
        {
          "name": "百事饮料批发",
          "contact_person": "张经理",
          "phone": "13800138001",
          "address": "市场路88号",
          "category": "饮料",
          "credit_days": 7,
          "status": "合作中",
          "remark": "送货上门"
        },
        {
          "name": "零食批发市场",
          "contact_person": "王老板",
          "phone": "13900139002",
          "address": "批发市场2号摊位",
          "category": "零食",
          "credit_days": 0,
          "status": "合作中",
          "remark": "需自提"
        },
        {
          "name": "烟草公司",
          "contact_person": "李主任",
          "phone": "13700137003",
          "address": "烟草专卖局",
          "category": "烟酒",
          "credit_days": 15,
          "status": "合作中",
          "remark": "正规渠道"
        }
      ]
    }
  ]
};
