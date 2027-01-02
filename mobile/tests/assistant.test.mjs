import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyAssistantIntent } from '../src/services/assistantIntents.ts'

test('classifies English and Swahili sales questions', () => {
  assert.equal(classifyAssistantIntent('How much have I sold today?'), 'today_sales')
  assert.equal(classifyAssistantIntent('What are my total sales this month?'), 'month_sales')
  assert.equal(classifyAssistantIntent('Nimeuza kiasi gani leo?'), 'today_sales')
  assert.equal(classifyAssistantIntent('Matumizi ya mwezi huu ni kiasi gani?'), 'expenses_month')
})

test('classifies stock and customer questions', () => {
  assert.equal(classifyAssistantIntent('Which products are low on stock?'), 'low_stock')
  assert.equal(classifyAssistantIntent('Bidhaa gani zimebaki chache?'), 'low_stock')
  assert.equal(classifyAssistantIntent('Which customers have outstanding balances?'), 'customer_debt')
  assert.equal(classifyAssistantIntent('Nani ana deni?'), 'customer_debt')
})

test('classifies profit and summary questions without SQL', () => {
  assert.equal(classifyAssistantIntent('What is my recorded profit?'), 'profit')
  assert.equal(classifyAssistantIntent('Nina faida kiasi gani?'), 'profit')
  assert.equal(classifyAssistantIntent('Give me a summary of my business performance'), 'summary')
})
